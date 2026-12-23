/** Redacción de secretos. Se aplica a toda salida remota y a todo lo que se guarda en memoria. */

const MASK = "[REDACTED]";
const NAME =
  "[\\w.-]*(?:password|passwd|passphrase|secret|token|credential|authpass|(?:api|private|access|auth|encryption|signing|secret)[_-]?key)s?";
const VALUE = "(?!\\[REDACTED\\])(?:\"(?:[^\"\\\\]|\\\\.)*\"|'[^']*'|[^\\s,;&\"'}\\]]+)";

const RULES: [RegExp, string][] = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, MASK],
  // esquema://usuario:clave@host
  [/\b([a-z][a-z0-9+.-]*:\/\/[^\s:/@"']*):[^\s@"']+@/gi, "$1:" + MASK + "@"],
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{4,}/g, "$1 " + MASK],
  // JWT, AWS, GitHub, OpenAI y similares
  [/\beyJ[\w-]{8,}\.[\w-]+\.[\w-]*/g, MASK],
  [/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g, MASK],
  [/\b(?:gh[pousr]_|github_pat_|sk-|xox[abp]-)[\w-]{8,}/g, MASK],
  // {"name":"DB_PASSWORD","value":"x"} y su versión YAML (manifiestos de Kubernetes)
  [new RegExp("(\"?name\"?\\s*:\\s*\"?" + NAME + "\"?\\s*,?\\s*\"?value\"?\\s*:\\s*)(?:" + VALUE + ")", "gi"), "$1" + MASK],
  // --password x, --token=x
  [new RegExp("(--" + NAME + "[ =])(?:" + VALUE + ")", "gi"), "$1" + MASK],
  [/\b(requirepass|masterauth)\s+\S+/gi, "$1 " + MASK],
  // CLAVE=x, clave: x, "clave":"x"
  [new RegExp("(" + NAME + "[\"']?\\s*[:=]\\s*)(?:" + VALUE + ")", "gi"), "$1" + MASK],
];

export function redactSecrets(input: string): string {
  return RULES.reduce((text, [re, to]) => text.replace(re, to), input);
}
