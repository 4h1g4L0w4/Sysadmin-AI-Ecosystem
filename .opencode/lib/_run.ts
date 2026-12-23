import { SshFailure } from "./_ssh";
import { InputError, type ToolContext, type ToolDef } from "./_tool";
import { CorruptToonError } from "./_toon";

/** Ejecuta una tool y convierte los errores esperables en texto para el modelo. */
export async function runTool(tool: ToolDef, input: any, ctx: ToolContext): Promise<string> {
  const args = input ?? {};
  const missing = (tool.input.required ?? []).filter((k) => args[k] === undefined || args[k] === "");
  if (missing.length) return `ERROR: falta ${missing.join(", ")}`;
  try {
    return (await tool.execute(args, ctx)) || "(sin salida)";
  } catch (e: any) {
    if (e instanceof SshFailure) return e.message;
    if (e instanceof InputError || e instanceof CorruptToonError) return `ERROR: ${e.message}`;
    return `ERROR interno en ${tool.name}: ${e?.message ?? e}`;
  }
}
