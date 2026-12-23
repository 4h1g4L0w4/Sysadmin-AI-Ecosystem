import fs from "fs";
import path from "path";
import { projectRoot } from "./_root";

export function parseEnv(raw: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const i = t.indexOf("=");
    if (i === -1) continue;
    const value = t.slice(i + 1).trim();
    env[t.slice(0, i).trim()] = value.replace(/^(["'])(.*)\1$/, "$2");
  }
  return env;
}

export function loadEnv(): Record<string, string> {
  const p = path.join(projectRoot(), ".env");
  return fs.existsSync(p) ? parseEnv(fs.readFileSync(p, "utf-8")) : {};
}
