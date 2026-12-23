import { execFile } from "child_process";
import { existsSync, readdirSync, readFileSync } from "fs";
import path from "path";
import { promisify } from "util";
import { memoryPaths } from "../_memory";
import { projectRoot } from "../_root";
import { bool, safeParam, schema, str, type ToolDef } from "../_tool";
import { decode } from "../vendor/toon.mjs";

const run = promisify(execFile);

export function checkLayout(): string {
  const root = projectRoot();
  const at = (...p: string[]) => path.join(root, ...p);
  const lines = [`Proyecto: ${root}`];
  let issues = 0;
  const ok = (m: string) => lines.push(`  ✓ ${m}`);
  const warn = (m: string) => lines.push(`  ⚠ ${m}`);
  const fail = (m: string) => {
    issues++;
    lines.push(`  ✗ ${m}`);
  };

  // Si esto se ejecuta, el plugin cargó: lo que queda por revisar es el resto del entorno.
  ok("plugin sysadmin cargado");
  if (existsSync(at(".opencode", "tools"))) warn(".opencode/tools/ existe, pero OpenCode V2 no lo carga: las tools van en .opencode/lib/tools/");
  const plugins = existsSync(at(".opencode", "plugins")) ? readdirSync(at(".opencode", "plugins")) : [];
  const extra = plugins.filter((f) => f !== "sysadmin.ts");
  if (extra.length) warn(`otros archivos en .opencode/plugins/ (se cargan como plugins): ${extra.join(", ")}`);

  try {
    const cfg = JSON.parse(readFileSync(at("opencode.json"), "utf-8"));
    if (cfg.permission) warn("opencode.json usa permission (V1); la clave de V2 es permissions");
    const ssh = (cfg.permissions ?? []).filter((r: any) => r.action === "shell" && /^(\*|ssh \*)$/.test(r.resource)).at(-1);
    if (ssh?.effect === "ask" || ssh?.effect === "deny") ok(`ssh manual: ${ssh.effect}`);
    else fail("ssh manual no pide confirmación en opencode.json");
  } catch (e: any) {
    fail(`opencode.json: ${e.message}`);
  }

  const skillsDir = at(".opencode", "skills");
  for (const d of existsSync(skillsDir) ? readdirSync(skillsDir) : []) {
    if (!existsSync(path.join(skillsDir, d, "SKILL.md"))) fail(`skill ${d} sin SKILL.md`);
  }

  const keys = existsSync(at("ssh-keys")) ? readdirSync(at("ssh-keys")).filter((f) => !f.endsWith(".pub") && !f.startsWith(".")) : [];
  ok(keys.length ? `ssh-keys/: ${keys.length} clave(s)` : "sin ssh-keys/: se usan ~/.ssh/config y el agente SSH");
  ok(existsSync(at(".env")) ? ".env presente" : ".env ausente (solo lo necesita digifort)");

  for (const [name, dir] of Object.entries(memoryPaths)) {
    if (!existsSync(dir())) {
      warn(`memoria: falta ${name} (memory action=init)`);
      continue;
    }
    if (!["hosts", "clusters", "observations"].includes(name)) continue;
    const files = readdirSync(dir()).filter((f) => f.endsWith(".toon"));
    const broken = files.filter((f) => {
      try {
        decode(readFileSync(path.join(dir(), f), "utf-8"));
        return false;
      } catch {
        return true;
      }
    });
    if (broken.length) fail(`memoria/${name}: ilegibles ${broken.join(", ")} (memory action=migrate)`);
    else ok(`memoria/${name}: ${files.length} archivo(s) legibles`);
  }
  lines.push("", issues ? `${issues} problema(s).` : "Todo en orden.");
  return lines.join("\n");
}

const selfCheck: ToolDef = {
  name: "self-check",
  description: "Verifica el ecosistema local: permisos, skills, claves y que la memoria sea legible. Usala si falla una tool o si el usuario lo pide, no al iniciar cada chat.",
  input: schema({}),
  execute: async () => checkLayout(),
};

const sync: ToolDef = {
  name: "opencode-sync",
  description: "Actualiza este repo con git pull --ff-only y verifica el resultado. Solo si el usuario lo pide.",
  input: schema({ pull: bool("Hacer git pull (default: false, solo verifica)"), branch: str("Rama (default: main)") }),
  confirm: (input) => (input?.pull === true ? `git pull ${input.branch ?? "main"}` : undefined),
  async execute(input) {
    const lines: string[] = [];
    if (input.pull === true) {
      const branch = safeParam(input.branch ?? "main", "branch", /^[a-zA-Z0-9_][\w.\/\-]*$/);
      const cwd = projectRoot();
      try {
        const { stdout: dirty } = await run("git", ["status", "--porcelain", "--untracked-files=no"], { cwd });
        if (dirty.trim()) lines.push("⚠ Hay cambios sin commitear: no se hizo pull.");
        else {
          const { stdout } = await run("git", ["pull", "--ff-only", "origin", branch], { cwd, timeout: 60_000 });
          lines.push(stdout.trim(), "Si cambió algo en .opencode/, reiniciá con: opencode service restart");
        }
      } catch (e: any) {
        lines.push(`⚠ git pull falló: ${String(e.stderr || e.message).trim()}`);
      }
      lines.push("");
    }
    return [...lines, checkLayout()].join("\n");
  },
};

export const ecosystemTools: ToolDef[] = [selfCheck, sync];
