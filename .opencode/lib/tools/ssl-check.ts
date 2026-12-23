import { runRemote, section, sshProps } from "../_ssh";
import { int, safeParam, safePort, schema, str, type ToolDef } from "../_tool";

export function buildSslScript(target: string, port: number, sni: string): string {
  const connect = `timeout 15 openssl s_client -connect '${target}:${port}' -servername '${sni}'`;
  return [
    `command -v openssl >/dev/null 2>&1 || { echo "==NO_OPENSSL=="; }`,
    `OUT=$(echo | ${connect} -showcerts 2>&1)`,
    `echo "==CERT=="`,
    `printf '%s\\n' "$OUT" | openssl x509 -noout -subject -issuer -startdate -enddate -serial -fingerprint -sha256 2>/dev/null`,
    `echo "==SANS=="`,
    `printf '%s\\n' "$OUT" | openssl x509 -noout -text 2>/dev/null | grep -A1 'Subject Alternative Name' | tail -1`,
    `echo "==CHAIN=="`,
    `printf '%s\\n' "$OUT" | grep -E '^ *[0-9]+ s:|^ +i:'`,
    `echo "==VERIFY=="`,
    `printf '%s\\n' "$OUT" | grep -E 'Verify return code|Verification' | sort -u`,
    `echo "==RAW=="`,
    `printf '%s\\n' "$OUT" | grep -v '^[A-Za-z0-9+/=]\\{40,\\}$' | tail -8`,
    ...["tls1", "tls1_1", "tls1_2", "tls1_3"].flatMap((v) => [
      `echo "==${v.toUpperCase()}=="`,
      `echo | ${connect} -${v} 2>&1 | grep -E 'Cipher is|unknown option|Unknown option|no protocols available' | head -1`,
    ]),
  ].join("\n");
}

/** "New, TLSv1.2, Cipher is ECDHE-..." si negoció; "(NONE)" si el servidor lo rechazó. */
export function tlsSupport(line: string | undefined): string {
  if (line && /Cipher is (?!\(NONE\))/.test(line)) return "soportado";
  if (line && /option|no protocols/i.test(line)) return "no verificable (el openssl del servidor no lo permite)";
  return "no soportado";
}

export function formatSsl(out: string, target: string, port: number, sni: string, now = Date.now()): string {
  if (out.includes("==NO_OPENSSL==")) return "ERROR: el servidor no tiene openssl.";
  const cert = section(out, "CERT");
  const end = cert.find((l) => l.startsWith("notAfter="))?.slice(9);
  if (!end) {
    return [`ERROR: no se obtuvo certificado de ${target}:${port} (SNI ${sni}). No implica que esté vencido.`, ...section(out, "RAW").map((l) => `  ${l}`)].join("\n");
  }
  const days = Math.floor((Date.parse(end) - now) / 86_400_000);
  const state = days < 0 ? `VENCIDO hace ${-days} días` : days < 30 ? `VENCE PRONTO: ${days} días` : `vigente, quedan ${days} días`;
  return [
    `=== TLS ${target}:${port} (SNI ${sni}) ===`,
    `Estado: ${state}`,
    ...cert.map((l) => `  ${l}`),
    `SANs: ${section(out, "SANS").join(" ").trim() || "ninguno"}`,
    "Cadena:",
    ...section(out, "CHAIN").map((l) => `  ${l.trim()}`),
    `Verificación: ${section(out, "VERIFY").map((l) => l.trim()).join("; ") || "sin datos"}`,
    ...[["1.0", "TLS1"], ["1.1", "TLS1_1"], ["1.2", "TLS1_2"], ["1.3", "TLS1_3"]].map(
      ([v, s]) => `TLS ${v}: ${tlsSupport(section(out, s)[0])}`,
    ),
  ].join("\n");
}

export const sslCheck: ToolDef = {
  name: "ssl-check",
  description:
    "Revisa el certificado TLS de un destino (target) conectándose desde un servidor (host) por SSH, solo lectura: vencimiento y días restantes, emisor, SANs, cadena, verificación y versiones TLS aceptadas. Usala ante errores de certificado o HTTPS.",
  input: schema(
    {
      ...sshProps,
      host: str("Servidor desde el que se prueba (se entra por SSH)"),
      target: str("Hostname a revisar, ej. 'example.com'"),
      targetPort: int("Puerto TLS (default: 443)"),
      sni: str("Nombre SNI (default: target)"),
    },
    ["host", "target"],
  ),
  async execute(input, ctx) {
    const target = safeParam(input.target, "target");
    const port = input.targetPort === undefined ? 443 : safePort(input.targetPort, "targetPort");
    const sni = input.sni ? safeParam(input.sni, "sni") : target;
    const { stdout, incomplete } = await runRemote(input, buildSslScript(target, port, sni), { label: `ssl-check ${target}:${port}`, timeoutMs: 90_000, ...ctx });
    return [formatSsl(stdout, target, port, sni), incomplete].filter(Boolean).join("\n\n");
  },
};
