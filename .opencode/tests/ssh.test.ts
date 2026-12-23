import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "fs";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runTool } from "../lib/_run";
import { resolveSshKey, sshCliArgs, sshOptions } from "../lib/_ssh";
import { allTools } from "../lib/tools";

const tool = (name: string) => allTools.find((t) => t.name === name)!;
let dir: string;
const env = { ...process.env };

/** Reemplaza ssh por un script para simular cada desenlace sin red. */
function fakeSsh(body: string) {
  writeFileSync(path.join(dir, "ssh"), `#!/bin/sh\n${body}\n`);
  chmodSync(path.join(dir, "ssh"), 0o755);
}
const RUN_LOCALLY = 'for a; do last="$a"; done; eval "$last"';

beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "ssh-"));
  process.env.PATH = `${dir}:${env.PATH}`;
  process.env.SYSADMIN_AI_ROOT = dir;
});
afterEach(() => {
  process.env = { ...env };
  rmSync(dir, { recursive: true, force: true });
});

describe("fallos de SSH", () => {
  const sshTools = allTools.filter((t) => "proxyJump" in t.input.properties);

  it("cubre todas las tools de diagnóstico remoto", () => expect(sshTools).toHaveLength(9));

  it.each(sshTools.map((t) => t.name))("%s informa SSH_ERROR y ningún dato", async (name) => {
    fakeSsh('echo "u@h: Permission denied (publickey)." >&2; exit 255');
    const out = await runTool(tool(name), { host: "h", target: "example.com" }, {});
    expect(out).toMatch(/^SSH_ERROR \(autenticación\) h/);
    expect(out).toContain("Permission denied");
    expect(out.split("\n")).toHaveLength(2);
  });

  it("avisa cuando la conexión se corta a mitad de camino", async () => {
    fakeSsh("echo __SYSADMIN_BEGIN__; echo parcial; exit 255");
    const out = await runTool(tool("debug"), { host: "h" }, {});
    expect(out).toContain("SALIDA INCOMPLETA");
    expect(out).toContain("parcial");
  });

  it("corta si se cancela", async () => {
    fakeSsh("exec sleep 30");
    const ac = new AbortController();
    setTimeout(() => ac.abort(), 100);
    expect(await runTool(tool("debug"), { host: "h" }, { signal: ac.signal })).toMatch(/^SSH_ERROR/);
  });
});

describe("ejecución", () => {
  it("sin acceso a Docker lo informa una sola vez", async () => {
    fakeSsh(RUN_LOCALLY);
    writeFileSync(path.join(dir, "docker"), "#!/bin/sh\necho permission denied >&2; exit 1\n", { mode: 0o755 });
    const out = await runTool(tool("docker-debug"), { host: "h" }, {});
    expect(out).toContain("SIN ACCESO A DOCKER");
    expect(out.match(/permission denied/g)).toHaveLength(1);
    expect(out).not.toContain("======");
  });

  it("corre el script completo y redacta la salida", async () => {
    fakeSsh(RUN_LOCALLY);
    process.env.FAKE = "1";
    const out = await runTool(tool("debug"), { host: "h" }, {});
    expect(out).toContain("====== SISTEMA ======");
    expect(out).toContain("====== JOURNAL");
    expect(out).not.toContain("__SYSADMIN");
    expect(out).not.toContain("INCOMPLETA");
  });
});

describe("validación", () => {
  it.each([
    ["debug", { host: "-oProxyCommand=x" }],
    ["debug", { host: "h; id" }],
    ["debug", { host: "h", port: 99999 }],
    ["debug", { host: "h", username: "-x" }],
    ["debug", { host: "h", service: "a'b" }],
    ["docker-debug", { host: "h", container: "$(id)" }],
    ["k8s-debug", { host: "h", namespace: "a b" }],
    ["k8s-debug", { host: "h", pod: "p" }],
    ["network-debug", { host: "h", target: "a;b" }],
    ["proxy-debug", { host: "h", proxy: "nginx", configPath: "/etc/$(id)" }],
    ["proxy-debug", { host: "h", configPath: "/etc/x" }],
    ["debug", {}],
  ])("%s rechaza %o", async (name, input) => {
    fakeSsh("echo NO_DEBIA_EJECUTARSE");
    expect(await runTool(tool(name), input, {})).toMatch(/^ERROR: /);
  });
});

describe("opciones", () => {
  it("elige la clave del host, la única, o ninguna", () => {
    const keys = path.join(dir, "ssh-keys");
    mkdirSync(keys);
    writeFileSync(path.join(keys, "web1"), "");
    writeFileSync(path.join(keys, "web1.pub"), "");
    expect(resolveSshKey("otro", dir)).toBe(path.join(keys, "web1"));
    writeFileSync(path.join(keys, "web2"), "");
    expect(resolveSshKey("web2", dir)).toBe(path.join(keys, "web2"));
    expect(resolveSshKey("otro", dir)).toBeUndefined();
  });

  it("arma los argumentos", () => {
    const args = sshCliArgs(sshOptions({ host: "h", port: 2222, username: "admin", proxyJump: "u@b:22" }), dir);
    expect(args.join(" ")).toContain("-p 2222 -l admin -J u@b:22");
    expect(args).toContain("BatchMode=yes");
  });
});
