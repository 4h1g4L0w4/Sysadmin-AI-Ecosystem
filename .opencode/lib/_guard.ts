/** Qué acciones piden confirmación siempre, aunque el usuario haya guardado antes un "permitir siempre". */

// Acceso remoto manual. Las tools de diagnóstico no pasan por acá: ejecutan ssh ellas mismas, con scripts de solo lectura.
const REMOTE = /(^|[\s"'`=\/(;|&])(ssh|scp|sftp|sshpass|rsync|evil-winrm)(?![\w.-])|\$\{?\w*ssh/i;
// Los ejecutables ssh-add, ssh-keygen, etc. son locales y quedan fuera por el (?![\w.-]).

const MEMORY = /(^|\/)memoria\/(entities|events)\//;

/** Motivo para pedir confirmación, o undefined si rige lo que diga opencode.json. */
export function mustAsk(action: string, resources: readonly string[]): string | undefined {
  if (action === "shell" && resources.some((r) => REMOTE.test(r))) return "Comando remoto manual: requiere confirmación";
  if (action === "edit" && resources.some((r) => MEMORY.test(r))) return "Edición manual de la memoria: usá memory-write";
  return undefined;
}
