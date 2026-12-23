import { existsSync } from "fs";
import { mkdir, readFile, rename, writeFile } from "fs/promises";
import path from "path";
// Copia local de @toon-format/toon 4.4.0 (MIT, sin dependencias): las tools cargan sin npm install.
import { decode, encode } from "./vendor/toon.mjs";

export class CorruptToonError extends Error {}

export async function readToon<T>(filePath: string): Promise<T | null> {
  if (!existsSync(filePath)) return null;
  const raw = await readFile(filePath, "utf-8");
  if (!raw.trim()) return null;
  try {
    return decode(raw) as T;
  } catch (e: any) {
    throw new CorruptToonError(
      `${path.basename(filePath)} no es TOON válido (${e?.message ?? e}). No se modificó. ` +
        `Usá la tool memory con action=migrate para ver la reparación propuesta.`,
    );
  }
}

let seq = 0;

/** Escritura atómica: verifica que lo codificado se pueda volver a leer antes de reemplazar. */
export async function writeToon(filePath: string, data: unknown): Promise<void> {
  const text = encode(data as any) + "\n";
  decode(text);
  await mkdir(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${++seq}.tmp`;
  await writeFile(tmp, text, "utf-8");
  await rename(tmp, filePath);
}

const locks = new Map<string, Promise<unknown>>();

/** Serializa lectura+escritura por archivo: el agente puede llamar tools en paralelo. */
export function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const next = (locks.get(key) ?? Promise.resolve()).then(fn, fn);
  locks.set(key, next.catch(() => {}));
  return next;
}
