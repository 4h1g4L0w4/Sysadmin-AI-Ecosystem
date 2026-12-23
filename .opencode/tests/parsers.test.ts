import { describe, expect, it } from "vitest";
import { formatPatch, parsePatch } from "../lib/tools/patch-status";
import { formatProxy, parseConfigTest, summarizeAccess } from "../lib/tools/proxy-debug";
import { buildLynisScript, parseLynis } from "../lib/tools/security-audit";
import { formatSsl, tlsSupport } from "../lib/tools/ssl-check";

const NOW = Date.parse("2026-12-23T12:00:00Z");
const DAY = 86_400;

describe("patch-status", () => {
  const apt = (upgradable: string, rest = "") =>
    `OS=Ubuntu 24.04\nPM=apt\n==UPGRADABLE==\nListing...\n${upgradable}\n==SIMULATE==\n${rest}\n==HELD==\n==ORPHANED==\nListing...\n==CACHE==\n${NOW / 1000 - 2 * DAY}\n==REBOOT==\nYES`;

  it("un host al día tiene 0 updates, sin contar Listing...", () => {
    const i = parsePatch(apt(""), NOW);
    expect(i.updates).toHaveLength(0);
    expect(i.orphaned).toHaveLength(0);
    expect(i.cacheDays).toBe(2);
  });

  it("separa seguridad, eliminados y reboot", () => {
    const i = parsePatch(
      apt(
        "openssl/noble-updates,noble-security 3.0.13-0ubuntu3.6 amd64 [upgradable from: 3.0.13-0ubuntu3.4]\nvim/noble-updates 2:9.1 amd64 [upgradable from: 2:9.0]",
        "Remv libfoo [1.0]\nInst openssl [3.0.13]",
      ),
      NOW,
    );
    expect(i.updates).toHaveLength(2);
    expect(i.security).toHaveLength(1);
    expect(i.removed).toEqual(["libfoo [1.0]"]);
    expect(i.reboot).toBe("YES");
  });

  it("sin quien informe el reinicio, no afirma que no hace falta", () => {
    const i = parsePatch(apt("").replace("YES", "KERNEL_OK"), NOW);
    expect(formatPatch(i, "h", "summary")).toContain("no se puede saber");
  });

  it("dnf: cuenta paquetes y no la sección Obsoleting", () => {
    const i = parsePatch(
      "OS=Rocky\nPM=dnf\n==UPGRADABLE==\nkernel.x86_64  5.14.0-503  baseos\nbash.x86_64  5.1.8-9  baseos\nObsoleting Packages\nfoo.noarch  1-1  baseos\nRC=100\n==SECURITY==\nRLSA-2026:1 Important/Sec. kernel-5.14.0-503.x86_64\n==SIMULATE==\nInstall  1 Package\nRemove   3 Packages\n==REBOOT==\nUNKNOWN",
      NOW,
    );
    expect(i.updates).toHaveLength(2);
    expect(i.security).toHaveLength(1);
    expect(i.removedCount).toBe(3);
    expect(formatPatch(i, "h", "summary")).toContain("no se pudo determinar");
  });

  it("dnf sin cache avisa en vez de informar 0 como real", () => {
    const i = parsePatch("OS=Rocky\nPM=dnf\n==UPGRADABLE==\nError: Cache-only enabled but no cache for 'baseos'\nRC=1\n==REBOOT==\nNO", NOW);
    expect(formatPatch(i, "h", "summary")).toContain("los conteos pueden no ser reales");
  });
});

describe("proxy-debug", () => {
  it("no confunde bytes con status", () => {
    const line = (status: number, bytes: number) =>
      `1.1.1.1 - - [23/Dec/2026:10:00:00 +0000] "GET /a?x=1 HTTP/1.1" ${status} ${bytes} "-" "Mozilla/5.0 (X11; Linux)"`;
    expect(summarizeAccess([line(200, 512), line(200, 404)])[0]).toBe("2 requests | 4xx: 0 | 5xx: 0");
    expect(summarizeAccess([line(502, 157), line(502, 157)])).toEqual(["2 requests | 4xx: 0 | 5xx: 2", "  2× 502 /a"]);
  });

  it("interpreta el test de config", () => {
    expect(parseConfigTest(["nginx: configuration file /etc/nginx/nginx.conf test is successful"])).toBe("válida");
    expect(parseConfigTest(["Syntax OK"])).toBe("válida");
    expect(parseConfigTest(['nginx: [emerg] unknown directive "x"'])).toContain("INVÁLIDA");
    expect(parseConfigTest(['open() "/run/nginx.pid" failed (13: Permission denied)'])).toContain("no verificable");
  });

  it("informa la ausencia de proxies y los que corren en contenedores", () => {
    const out = formatProxy("==CONTAINERS==\nweb (nginx:1.27) Up 2 days\n==DONE==", "h", "auto");
    expect(out).toContain("No se encontraron proxies instalados");
    expect(out).toContain("web (nginx:1.27)");
  });

  it("detecta proxies en pods aunque no haya acceso a Docker ni a Kubernetes", () => {
    const out = formatProxy("==CONTAINERS==\n==PROCESSES==\n      3 nginx en pod de Kubernetes\n      1 traefik en pod de Kubernetes\n==DONE==", "h", "auto");
    expect(out).toContain("nginx en pod de Kubernetes (3 proceso(s))");
    expect(out).toContain("pero sí en ejecución");
  });
});

describe("security-audit", () => {
  it("lee el formato real de Lynis, con corchetes vacíos", () => {
    const r = parseLynis(["hardening_index=64", "warning[]=AUTH-9308|No password set for single mode|-|-|", "suggestion[]=SSH-7408|Harden SSH|x|-|"]);
    expect(r).toEqual({ index: "64", warnings: ["AUTH-9308 | No password set for single mode"], suggestions: ["SSH-7408 | Harden SSH | x"] });
  });

  it("no descarga sin permiso ni ejecuta nada desde un /tmp fijo", () => {
    expect(buildLynisScript(false)).not.toMatch(/curl|wget/);
    expect(buildLynisScript(true)).toContain("sha256sum -c");
    expect(buildLynisScript(true)).not.toContain("/tmp/lynis");
  });
});

describe("ssl-check", () => {
  const cert = (end: string) => `==CERT==\nsubject=CN = x\nnotAfter=${end}\n==RAW==\n==TLS1_2==\nNew, TLSv1.2, Cipher is ECDHE-RSA\n==TLS1_3==\nNew, (NONE), Cipher is (NONE)`;

  it("calcula los días restantes", () => {
    expect(formatSsl(cert("Jan  2 12:00:00 2027 GMT"), "x", 443, "x", NOW)).toContain("VENCE PRONTO: 10 días");
    expect(formatSsl(cert("Dec 13 12:00:00 2026 GMT"), "x", 443, "x", NOW)).toContain("VENCIDO hace 10 días");
  });

  it("un fallo de conexión no es un certificado vencido", () => {
    const out = formatSsl("==CERT==\n==RAW==\nconnect:errno=111", "x", 443, "x", NOW);
    expect(out).toMatch(/^ERROR: no se obtuvo certificado/);
    expect(out).not.toMatch(/VENCIDO|soportado/);
  });

  it("distingue versiones TLS", () => {
    expect(tlsSupport("New, TLSv1.2, Cipher is ECDHE-RSA")).toBe("soportado");
    expect(tlsSupport("New, (NONE), Cipher is (NONE)")).toBe("no soportado");
    expect(tlsSupport("s_client: Unknown option: -tls1")).toContain("no verificable");
    expect(tlsSupport(undefined)).toBe("no soportado");
  });
});
