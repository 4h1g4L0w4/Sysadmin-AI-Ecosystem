import { spawn } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { redactSecrets } from "./_redact";
import { projectRoot } from "./_root";
import { InputError, int, safeParam, safePort, str, type ToolContext } from "./_tool";

export interface SshOptions {
  host: string;
  port?: number;
  username?: string;
  identityFile?: string;
  proxyJump?: string;
}

export interface SshResult {
  /** Se conectó y el script remoto llegó al final. */
  ok: boolean;
  /** Se conectó, aunque la salida pueda estar incompleta. */
  connected: boolean;
  timedOut: boolean;
  exitCode: number | null;
  stdout: string;
  stderr: string;
}

/** Parámetros SSH comunes a todas las tools de diagnóstico. */
export const sshProps = {
  host: str("Hostname, IP o alias de ~/.ssh/config del servidor"),
  port: int("Puerto SSH. Omitir para usar ~/.ssh/config o 22"),
  username: str("Usuario SSH. Omitir para usar ~/.ssh/config"),
  identityFile: str("Ruta a la clave privada. Omitir para usar ssh-keys/, ~/.ssh/config o el agente"),
  proxyJump: str("Bastión SSH, ej. 'user@bastion:22'"),
};

export function sshOptions(input: any): SshOptions {
  return {
    host: safeParam(input.host, "host"),
    port: input.port === undefined ? undefined : safePort(input.port, "port"),
    username: input.username ? safeParam(input.username, "username", /^[a-zA-Z0-9_][\w.@\\-]*$/) : undefined,
    identityFile: input.identityFile || resolveSshKey(input.host),
    proxyJump: input.proxyJump
      ? safeParam(input.proxyJump, "proxyJump", /^[a-zA-Z0-9_][\w@.:,\-]*$/)
      : undefined,
  };
}

/**
 * Clave en ssh-keys/: la que se llama como el host o, si hay una sola, esa.
 * Con varias y ninguna coincidente no adivina: deja decidir a ~/.ssh/config y al agente.
 */
export function resolveSshKey(host: string, root = projectRoot()): string | undefined {
  const dir = path.join(root, "ssh-keys");
  if (!fs.existsSync(dir)) return undefined;
  const keys = fs.readdirSync(dir).filter((f) => !f.endsWith(".pub") && !f.startsWith("."));
  const key = keys.find((f) => f === host) ?? (keys.length === 1 ? keys[0] : undefined);
  return key && path.join(dir, key);
}

export function sshCliArgs(o: SshOptions, root = projectRoot()): string[] {
  const known = [path.join(root, ".ssh_known_hosts"), path.join(os.homedir(), ".ssh", "known_hosts")];
  const args = [
    "-o", "LogLevel=ERROR",
    "-o", "StrictHostKeyChecking=accept-new",
    "-o", "UserKnownHostsFile=" + known.map((p) => `"${p}"`).join(" "),
    "-o", "ConnectTimeout=15",
    "-o", "ServerAliveInterval=15",
    "-o", "BatchMode=yes",
  ];
  if (o.port) args.push("-p", String(o.port));
  if (o.username) args.push("-l", o.username);
  if (o.identityFile) args.push("-i", o.identityFile);
  if (o.proxyJump) args.push("-J", o.proxyJump);
  return args;
}

const BEGIN = "__SYSADMIN_BEGIN__";
const END = "__SYSADMIN_END__";
const MAX_OUTPUT = 20 * 1024 * 1024;

/**
 * Las marcas distinguen "no conectó", "conectó pero se cortó" y "terminó". LC_ALL=C evita que
 * los parsers fallen en servidores en español; PATH suma sbin para usuarios sin root.
 */
export function wrapScript(script: string): string {
  const body = [
    // Partidas con comillas: si no, `ps` mostraría la marca de fin dentro de la propia salida.
    `echo ${BEGIN.replace("_S", '_""S')}`,
    `export LC_ALL=C PATH="$PATH:/usr/local/sbin:/usr/sbin:/sbin"`,
    script,
    `echo ${END.replace("_S", '_""S')}`,
  ].join("\n");
  return `sh -c '${body.replace(/'/g, `'\\''`)}'`;
}

export function parseResult(raw: string, stderr: string, exitCode: number | null, timedOut: boolean): SshResult {
  const begin = raw.indexOf(BEGIN);
  const connected = begin !== -1;
  let stdout = connected ? raw.slice(begin + BEGIN.length).replace(/^\r?\n/, "") : "";
  const end = stdout.lastIndexOf(END);
  if (end !== -1) stdout = stdout.slice(0, end);
  return {
    ok: connected && end !== -1,
    connected,
    timedOut,
    exitCode,
    stdout: redactSecrets(stdout).trimEnd(),
    stderr: redactSecrets(stderr).trim(),
  };
}

function auditLog(o: SshOptions, label: string): void {
  try {
    const dir = path.join(projectRoot(), "memoria", "events", "audit");
    fs.mkdirSync(dir, { recursive: true });
    const via = o.proxyJump ? ` (via ${o.proxyJump})` : "";
    fs.appendFileSync(
      path.join(dir, "ssh.log"),
      `[${new Date().toISOString()}] ${o.username ?? "(ssh-config)"}@${o.host}${via} — ${label}\n`,
    );
  } catch {
    // la auditoría es best-effort: no debe impedir un diagnóstico
  }
}

export function sshExec(
  o: SshOptions,
  script: string,
  { label, timeoutMs = 60_000, signal }: { label: string; timeoutMs?: number } & ToolContext,
): Promise<SshResult> {
  auditLog(o, label);
  return new Promise((resolve) => {
    let out = "";
    let err = "";
    let timedOut = false;
    const child = spawn("ssh", [...sshCliArgs(o), "--", o.host, wrapScript(script)], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    const kill = () => child.kill("SIGTERM");
    const timer = setTimeout(() => {
      timedOut = true;
      kill();
    }, timeoutMs);
    signal?.addEventListener("abort", kill, { once: true });
    if (signal?.aborted) kill();
    const done = (code: number | null) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", kill);
      resolve(parseResult(out, err, code, timedOut));
    };
    child.stdout.setEncoding("utf-8").on("data", (d) => {
      if (out.length < MAX_OUTPUT) out += d;
    });
    child.stderr.setEncoding("utf-8").on("data", (d) => {
      if (err.length < 64_000) err += d;
    });
    child.on("error", (e) => {
      err += e.message;
      done(null);
    });
    child.on("close", done);
  });
}

/** SSH_ERROR con la causa, para que el agente pregunte en vez de reintentar. */
export function sshError(o: SshOptions, r: SshResult): string {
  const e = r.stderr;
  const cause = r.timedOut || /timed out/i.test(e) ? "timeout"
    : /Permission denied|Too many authentication/i.test(e) ? "autenticación"
    : /REMOTE HOST IDENTIFICATION|Host key verification/i.test(e) ? "la clave del host cambió o no es confiable"
    : /Could not resolve/i.test(e) ? "DNS"
    : /refused/i.test(e) ? "conexión rechazada"
    : /No route|unreachable/i.test(e) ? "sin ruta al host"
    : "conexión";
  return `SSH_ERROR (${cause}) ${o.host}${o.port ? ":" + o.port : ""}\n${e || "ssh no devolvió detalle"}`;
}

export class SshFailure extends Error {}

/**
 * Ejecuta y devuelve la salida. Si no conectó lanza SshFailure, así ninguna tool puede
 * interpretar un fallo de conexión como "todo en orden".
 */
export async function runRemote(
  input: any,
  script: string,
  opts: { label: string; timeoutMs?: number } & ToolContext,
): Promise<{ stdout: string; incomplete: string }> {
  const o = sshOptions(input);
  const r = await sshExec(o, script, opts);
  if (!r.connected) throw new SshFailure(sshError(o, r));
  const why = r.timedOut ? `timeout de ${(opts.timeoutMs ?? 60_000) / 1000}s` : "se cortó la conexión";
  return {
    stdout: r.stdout,
    incomplete: r.ok ? "" : `⚠ SALIDA INCOMPLETA: ${why}. Lo que falta no significa "sin problemas".`,
  };
}

const MAX_TEXT = 60_000;

/** Para tools que devuelven la salida tal cual. */
export async function runReport(
  input: any,
  script: string,
  opts: { label: string; timeoutMs?: number } & ToolContext,
): Promise<string> {
  const { stdout, incomplete } = await runRemote(input, script, opts);
  const text = stdout.length > MAX_TEXT
    ? `${stdout.slice(0, MAX_TEXT * 0.7)}\n\n[... ${stdout.length - MAX_TEXT} caracteres omitidos ...]\n\n${stdout.slice(-MAX_TEXT * 0.3)}`
    : stdout;
  return incomplete ? `${incomplete}\n\n${text}\n\n${incomplete}` : text;
}

/** Sección de reporte. Conserva stderr: "permission denied" también es diagnóstico. */
export function sec(title: string, ...cmds: string[]): string {
  return `echo "====== ${title} ======"\n{\n${cmds.join("\n")}\n} 2>&1`;
}

/** Ejecuta cmd solo si el binario existe. */
export function ifHas(bin: string, cmd: string, otherwise = `echo "[${bin} no disponible]"`): string {
  return `if command -v ${bin} >/dev/null 2>&1; then ${cmd}; else ${otherwise}; fi`;
}

/** Corre el script solo si probe funciona; si no, informa una vez la causa en lugar de repetirla por sección. */
export function ifAccess(what: string, probe: string, script: string): string {
  return `if E=$(${probe} 2>&1 >/dev/null); then\n${script}\nelse echo "SIN ACCESO A ${what} con este usuario SSH. No se pudo revisar nada; no implica que esté vacío o caído."; printf '%s\\n' "$E" | tail -2; fi`;
}

/** Extrae las líneas entre ==NAME== y la próxima marca. */
export function section(output: string, name: string): string[] {
  const lines = output.split("\n");
  const start = lines.indexOf(`==${name}==`);
  if (start === -1) return [];
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => /^==[A-Z0-9_]+==$/.test(l));
  return (end === -1 ? rest : rest.slice(0, end)).filter((l) => l.trim());
}

export { InputError };
