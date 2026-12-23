/** Contrato de una tool, independiente de OpenCode. El plugin adapta esto a la API V2. */

export interface JsonSchema {
  type: "object";
  properties: Record<string, unknown>;
  required?: string[];
  additionalProperties: false;
}

export interface ToolContext {
  signal?: AbortSignal;
}

export interface ToolDef {
  name: string;
  description: string;
  input: JsonSchema;
  /** Si devuelve un texto, el plugin pide permiso (acción = nombre de la tool, recurso = ese texto) antes de ejecutar. */
  confirm?(input: any): string | undefined;
  execute(input: any, ctx: ToolContext): Promise<string>;
}

export const str = (description: string) => ({ type: "string", description });
export const int = (description: string) => ({ type: "integer", description });
export const bool = (description: string) => ({ type: "boolean", description });
export const oneOf = (values: readonly string[], description: string) => ({
  type: "string",
  enum: [...values],
  description,
});

export function schema(properties: Record<string, unknown>, required: string[] = []): JsonSchema {
  return { type: "object", properties, required, additionalProperties: false };
}

/** Error de uso: se devuelve como texto al modelo, sin stack trace. */
export class InputError extends Error {}

const SAFE_PARAM = /^[a-zA-Z0-9_@.:][a-zA-Z0-9_@.:\-]*$/;

/** Valida un valor que va a terminar en un comando. No admite guion inicial (inyección de flags). */
export function safeParam(value: unknown, name: string, pattern: RegExp = SAFE_PARAM): string {
  if (typeof value !== "string" || !pattern.test(value)) {
    throw new InputError(`${name} inválido: '${String(value)}'`);
  }
  return value;
}

export function safePort(value: unknown, name: string): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 65535) {
    throw new InputError(`${name} inválido: '${String(value)}' (1-65535)`);
  }
  return n;
}

export function choice<T extends string>(value: unknown, values: readonly T[], fallback: T, name: string): T {
  if (value === undefined || value === null || value === "") return fallback;
  if (!values.includes(value as T)) {
    throw new InputError(`${name} inválido: '${String(value)}'. Válidos: ${values.join(", ")}`);
  }
  return value as T;
}
