import { existsSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";

/**
 * Raíz del repo. Sale de la ubicación de este archivo (.opencode/lib/_root.ts) y no de
 * process.cwd(): el servidor de OpenCode V2 corre en segundo plano con otro directorio.
 */
function findRepoRoot(): string {
  if (process.env.SYSADMIN_AI_ROOT) return process.env.SYSADMIN_AI_ROOT;
  const fromFile = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
  if (existsSync(path.join(fromFile, "AGENTS.md"))) return fromFile;
  return process.cwd();
}

export function projectRoot(): string {
  return findRepoRoot();
}
