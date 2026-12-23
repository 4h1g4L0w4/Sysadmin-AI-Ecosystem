import { runRemote, section, sshProps } from "../_ssh";
import { bool, choice, oneOf, schema, type ToolDef } from "../_tool";

const VERSION = "3.1.7";
const URL = `https://github.com/CISOfy/lynis/archive/refs/tags/${VERSION}.tar.gz`;
const SHA256 = "48d829d0dc2c583a3e838cc09a7190b69a3af844bcb913c7cf9c0226b04b95c5";
const MODES = ["quick", "full"] as const;

/**
 * Todo va a un mktemp -d propio que se borra al salir. Nunca se ejecuta un Lynis encontrado en
 * /tmp: ahí puede escribir cualquier usuario del servidor.
 */
export function buildLynisScript(allowDownload: boolean): string {
  const download = [
    `  if command -v curl >/dev/null 2>&1; then curl -fsSL --max-time 60 -o "$DIR/lynis.tgz" '${URL}'`,
    `  elif command -v wget >/dev/null 2>&1; then wget -q -T 60 -O "$DIR/lynis.tgz" '${URL}'`,
    `  else fail SIN_CURL_NI_WGET; fi || fail DESCARGA`,
    `  echo '${SHA256}  '"$DIR/lynis.tgz" | sha256sum -c - >/dev/null 2>&1 || fail CHECKSUM`,
    `  tar xzf "$DIR/lynis.tgz" --no-same-owner -C "$DIR" || fail EXTRACCION`,
    `  cd "$DIR/lynis-${VERSION}" && BIN=./lynis`,
  ];
  return [
    `(`,
    `fail() { echo "==FAIL_$1=="; exit 0; }`,
    `DIR=$(mktemp -d) || fail MKTEMP`,
    `trap 'rm -rf "$DIR"' EXIT`,
    `if command -v lynis >/dev/null 2>&1; then BIN=lynis; else`,
    ...(allowDownload ? download : [`  fail NO_INSTALADO`]),
    `fi`,
    `timeout 280 "$BIN" audit system --quick --no-colors --logfile "$DIR/lynis.log" --report-file "$DIR/report.dat" >/dev/null 2>&1`,
    `echo "==REPORT=="; cat "$DIR/report.dat" 2>/dev/null`,
    `)`,
  ].join("\n");
}

/** Lynis escribe warning[]=TEST|mensaje|detalle|solución| */
export function parseLynis(report: string[]): { index: string; warnings: string[]; suggestions: string[] } {
  const pick = (kind: string) =>
    report
      .filter((l) => l.startsWith(`${kind}[]=`))
      .map((l) => l.slice(kind.length + 3).split("|").filter((x) => x && x !== "-").join(" | "));
  return {
    index: report.find((l) => l.startsWith("hardening_index="))?.split("=")[1] ?? "N/D",
    warnings: pick("warning"),
    suggestions: pick("suggestion"),
  };
}

const FAILS: Record<string, string> = {
  NO_INSTALADO:
    "Lynis no está instalado en el servidor. Preguntale al usuario si autoriza descargarlo a un directorio temporal (se borra al terminar) y repetí con allowDownload=true.",
  SIN_CURL_NI_WGET: "ERROR: el servidor no tiene curl ni wget.",
  DESCARGA: "ERROR: falló la descarga de Lynis desde GitHub.",
  CHECKSUM: "ERROR: el checksum de Lynis no coincide. No se ejecutó.",
  EXTRACCION: "ERROR: no se pudo extraer Lynis.",
  MKTEMP: "ERROR: no se pudo crear un directorio temporal en el servidor.",
};

export const securityAudit: ToolDef = {
  name: "security-audit",
  description:
    "Auditoría de seguridad con Lynis por SSH: hardening index, warnings y sugerencias. Tarda varios minutos. No cambia la configuración del servidor; solo usa un directorio temporal que borra. Usala ante pedidos de auditoría, hardening o CIS.",
  input: schema(
    {
      ...sshProps,
      mode: oneOf(MODES, "quick: top 10 (default). full: todos los hallazgos"),
      allowDownload: bool("Permite descargar Lynis si no está instalado. Solo con autorización del usuario"),
    },
    ["host"],
  ),
  confirm: (input) => (input?.allowDownload === true ? `descargar Lynis en ${input.host}` : undefined),
  async execute(input, ctx) {
    const mode = choice(input.mode, MODES, "quick", "mode");
    const { stdout, incomplete } = await runRemote(input, buildLynisScript(input.allowDownload === true), {
      label: "security-audit",
      timeoutMs: 360_000,
      ...ctx,
    });
    const fail = stdout.match(/==FAIL_(\w+)==/)?.[1];
    if (fail) return FAILS[fail] ?? `ERROR: ${fail}`;
    const report = section(stdout, "REPORT");
    if (!report.length) return [`ERROR: Lynis no generó reporte.`, incomplete].filter(Boolean).join("\n");
    const r = parseLynis(report);
    const max = mode === "full" ? Infinity : 10;
    const block = (title: string, rows: string[]) =>
      rows.length ? ["", `--- ${title} (${rows.length}) ---`, ...rows.slice(0, max).map((x) => `  - ${x}`), ...(rows.length > max ? [`  ... y ${rows.length - max} más (mode=full)`] : [])] : [];
    return [
      `=== Lynis: ${input.host} ===`,
      `Hardening index: ${r.index}`,
      `Warnings: ${r.warnings.length} | Sugerencias: ${r.suggestions.length}`,
      ...block("Warnings", r.warnings),
      ...block("Sugerencias", r.suggestions),
      ...(incomplete ? ["", incomplete] : []),
    ].join("\n");
  },
};
