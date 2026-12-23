import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "fs";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { assessHealth, buildContext, detectConflicts, detectStale, loadProfile, normalizeProfile, obsWeekKey, resolveHostId, sanitizeEntityId } from "../lib/_memory";
import { runTool } from "../lib/_run";
import { salvage } from "../lib/_salvage";
import { allTools } from "../lib/tools";

const call = (name: string, input: any) => runTool(allTools.find((t) => t.name === name)!, input, {});
let root: string;
const hostFile = (h: string) => path.join(root, "memoria/entities/hosts", `${h}.toon`);

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), "mem-"));
  process.env.SYSADMIN_AI_ROOT = root;
  mkdirSync(path.join(root, "memoria/entities/hosts"), { recursive: true });
});
afterEach(() => {
  delete process.env.SYSADMIN_AI_ROOT;
  rmSync(root, { recursive: true, force: true });
});

const META = "source,observed_at,confidence,ttl_days";
const BROKEN = `schema: sysadmin.host-profile.v1
entity: host:web1
host: web1
hostname: web1.example.com
last_seen: 2026-12-11T02:41:00.000Z

facts[3]{key,value,${META}}:
  host.ip,10.0.0.5,ssh,2026-12-11T02:41:00.000Z,0.95,90
  storage.root,25G al 95% (24G usados, 1.4G libres),ssh,2026-12-11T02:41:00.000Z,0.95,1
  etcd.hosts,"none, borrado"

known_risks[2]{risk,detail,observed_at}:
  "disco lleno","RESUELTO: se amplio, ok",2026-12-11T02:41:00.000Z
  "backup viejo","en /root, 4G",2026-12-11T02:41:00.000Z
`;

describe("obsWeekKey", () => {
  it.each([
    ["2026-12-23", "2026-W52"],
    ["2027-01-01", "2026-W53"],
    ["2027-01-06", "2027-W01"],
    ["2024-12-30", "2025-W01"],
  ])("%s es %s", (d, w) => expect(obsWeekKey(new Date(d + "T12:00:00Z"))).toBe(w));
});

describe("sanitizeEntityId", () => {
  it.each([
    ["  Host:Web-1 ", "web-1"],
    ["../../etc/passwd", "etc_passwd"],
    ["", "unknown"],
  ])("%s", (a, b) => expect(sanitizeEntityId(a).replace(/^_+/, "")).toBe(b));
  it("nunca produce separadores de ruta", () => expect(sanitizeEntityId("a/../b\\c")).not.toMatch(/[\/\\]|\.\./));
});

describe("escritura y lectura", () => {
  it("solo exige key, value y source, y el contexto muestra los facts", async () => {
    const out = await call("memory-write", {
      host: "web1",
      observations: [
        { key: "os.name", value: "Ubuntu 24.04", source: "recon" },
        { key: "service.nginx", value: "active", source: "debug", port: "443" },
        { key: "port.tcp.443", value: "LISTEN", source: "debug" },
      ],
    });
    expect(out).toContain("1 servicios, 1 puertos, 1 facts");
    const ctx = await call("memory-read-context", { host: "web1" });
    expect(ctx).toContain("os.name,Ubuntu 24.04");
    expect(ctx).toContain("role: reverse-proxy");
    expect(existsSync(path.join(root, "memoria/views/host-context/web1.toon"))).toBe(true);
  });

  it("abre riesgos críticos y los cierra", async () => {
    const risk = (status: string, observed_at: string) => ({
      host: "web1",
      observations: [{ key: "risk.disco", value: "raiz al 98%", source: "debug", severity: "critical", status, observed_at }],
    });
    await call("memory-write", risk("open", "2026-12-01T00:00:00Z"));
    expect(assessHealth((await loadProfile("web1"))!).health).toBe("critical");
    await call("memory-write", risk("resolved", "2026-12-02T00:00:00Z"));
    expect(assessHealth((await loadProfile("web1"))!).health).toBe("ok");
    await call("memory-compact", { host: "web1" });
    expect(assessHealth((await loadProfile("web1"))!).health).toBe("ok");
  });

  it("no guarda secretos en value ni en summary", async () => {
    await call("memory-write", { host: "web1", observations: [{ key: "app.cfg", value: "DB_PASSWORD=FAKEVAL1", source: "ssh" }] });
    expect(readFileSync(hostFile("web1"), "utf-8")).not.toContain("FAKEVAL1");
    await call("memory-log-change", { host: "web1", summary: "token=FAKEVAL1", id: "c1" });
    expect(readFileSync(path.join(root, "memoria/events/changes/c1.toon"), "utf-8")).not.toContain("FAKEVAL1");
  });

  it("limita a un día la vigencia de las métricas de uso", async () => {
    await call("memory-write", { host: "web1", observations: [{ key: "disk.root.used_percent", value: 83, source: "debug", ttl_days: 7 }, { key: "os.name", value: "Debian", source: "recon", ttl_days: 60 }] });
    expect((await loadProfile("web1"))!.facts.map((f) => f.ttl_days)).toEqual([1, 60]);
  });

  it("no pierde escrituras concurrentes", async () => {
    await Promise.all(Array.from({ length: 12 }, (_, i) => call("memory-write", { host: "web1", observations: [{ key: `app.k${i}`, value: i, source: "t" }] })));
    expect((await loadProfile("web1"))!.facts).toHaveLength(12);
  });

  it("no pisa un evento existente", async () => {
    await call("memory-log-incident", { host: "h", summary: "a", status: "open", id: "x" });
    expect(await call("memory-log-incident", { host: "h", summary: "b", status: "open", id: "x" })).toMatch(/^ERROR: ya existe/);
  });
});

describe("archivos corruptos", () => {
  it.each([
    ["memory-write", { host: "web1", observations: [{ key: "a", value: 1, source: "t" }] }],
    ["memory-relation", { action: "add", from: "web1", relation: "conecta-a", to: "db1" }],
    ["memory-compact", { host: "web1" }],
    ["memory-read-context", { host: "web1" }],
  ])("%s falla y no toca el archivo", async (name, input) => {
    writeFileSync(hostFile("web1"), BROKEN);
    expect(await call(name, input)).toMatch(/^ERROR: web1\.toon no es TOON válido/);
    expect(readFileSync(hostFile("web1"), "utf-8")).toBe(BROKEN);
    expect(existsSync(path.join(root, "memoria/events/observations"))).toBe(false);
  });
});

describe("migrate", () => {
  it("repara sin perder filas, simula por defecto y deja backup", async () => {
    const { data, repairs } = salvage(BROKEN);
    expect(data.facts.map((f: any) => f.value)).toEqual(["10.0.0.5", "25G al 95% (24G usados, 1.4G libres)", "none, borrado"]);
    expect(repairs).toHaveLength(2);

    writeFileSync(hostFile("web1"), BROKEN);
    expect(await call("memory", { action: "migrate" })).toContain("SIMULACIÓN");
    expect(readFileSync(hostFile("web1"), "utf-8")).toBe(BROKEN);

    const out = await call("memory", { action: "migrate", apply: true });
    const backup = out.match(/Originales en (\S+)\//)![1];
    expect(readFileSync(path.join(root, backup, "entities/hosts/web1.toon"), "utf-8")).toBe(BROKEN);
    const p = (await loadProfile("web1"))!;
    expect(p.known_risks.map((r) => [r.id, r.status])).toEqual([["disco-lleno", "resolved"], ["backup-viejo", "open"]]);
    expect(await call("memory", { action: "migrate" })).toBe("Nada para migrar.");
  });

  it("rechaza lo ambiguo", () => {
    expect(() => salvage("a[1]{x,y}:\n  uno,dos,tres")).toThrow(/ambigua/);
  });
});

describe("normalizeProfile", () => {
  it("acepta risks y arrays faltantes", () => {
    const p = normalizeProfile({ host: "h", risks: [{ id: "r1", severity: "high", summary: "x", status: "open" }] }, "h");
    expect(p.known_risks).toHaveLength(1);
    expect(p.relations).toEqual([]);
    expect(assessHealth(p).health).toBe("critical");
    expect(() => buildContext(p)).not.toThrow();
  });
});

describe("consultas", () => {
  const row = { source: "t", observed_at: "2026-12-01T00:00:00Z", confidence: 1, ttl_days: 1 };

  it("LISTEN no es conflicto; un puerto cerrado sí", () => {
    const base = { host: "h", services: [{ name: "nginx", status: "active", port: 443, ...row }] };
    const port = (state: string) => normalizeProfile({ ...base, ports: [{ proto: "tcp", port: 443, state, ...row }] }, "h");
    expect(detectConflicts(port("LISTEN"))).toHaveLength(0);
    expect(detectConflicts(port("closed"))[0].type).toBe("service_port_mismatch");
  });

  it("expired_since es la fecha real de vencimiento", () => {
    const p = normalizeProfile({ host: "h", facts: [{ key: "a", value: 1, ...row }] }, "h");
    expect(detectStale(p)[0].expired_since).toBe("2026-12-02T00:00:00.000Z");
  });

  it("encuentra el perfil por hostname o IP", async () => {
    writeFileSync(hostFile("web1"), BROKEN);
    await call("memory", { action: "migrate", apply: true });
    expect(await resolveHostId("10.0.0.5")).toBe("web1");
    expect(await resolveHostId("web1.example.com")).toBe("web1");
    expect(await resolveHostId("10.0.0.9")).toBe("10.0.0.9");
  });

  it("relacionar no crea perfiles vacíos", async () => {
    expect(await call("memory-relation", { action: "add", from: "a", relation: "conecta-a", to: "b" })).toMatch(/^ERROR/);
    expect(existsSync(hostFile("a"))).toBe(false);
  });
});
