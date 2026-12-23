import { existsSync } from "fs";
import { copyFile, mkdir, readdir, readFile } from "fs/promises";
import path from "path";
import {
  buildContext, compactHost, detectConflicts, detectStale, ensureMemoryLayout, loadProfile, memoryPaths, mergeRelations,
  normalizeProfile, nowIso, RISK_STATUS, sanitizeEntityId, SEVERITIES, updateProfile, writeObservations,
} from "../_memory";
import { redactSecrets } from "../_redact";
import { projectRoot } from "../_root";
import { salvage } from "../_salvage";
import { bool, choice, InputError, oneOf, schema, str, type ToolDef } from "../_tool";
import { withLock, writeToon } from "../_toon";
import { encode } from "../vendor/toon.mjs";

const host = str("Hostname, IP o alias del servidor");
const noProfile = (h: string) => `No hay memoria de ${h}. Si es un servidor nuevo, corré recon.`;

const required = (value: unknown, name: string): string => {
  if (typeof value !== "string" || !value.trim()) throw new InputError(`falta ${name}`);
  return value.trim();
};

const readContext: ToolDef = {
  name: "memory-read-context",
  description:
    "Lee lo que ya se sabe de un servidor: salud, servicios, puertos, facts vigentes, riesgos, relaciones y datos vencidos. Usala antes de diagnosticar un host conocido.",
  input: schema({ host }, ["host"]),
  async execute(input) {
    const h = required(input.host, "host");
    const profile = await loadProfile(h);
    if (profile) return encode(buildContext(profile) as any);
    const legacy = path.join(projectRoot(), "memoria", "hosts", `${sanitizeEntityId(h)}.md`);
    return existsSync(legacy) ? `# Memoria legacy en Markdown\n\n${await readFile(legacy, "utf-8")}` : noProfile(h);
  },
};

const write: ToolDef = {
  name: "memory-write",
  description:
    "Guarda en memoria lo observado de un servidor. Llamala una sola vez al final, con todos los hallazgos del turno. Nunca incluyas contraseñas ni tokens.",
  input: schema(
    {
      host,
      observations: {
        type: "array",
        minItems: 1,
        items: {
          type: "object",
          properties: {
            key: str("service.<nombre>, port.<tcp|udp>.<n>, risk.<id> o un fact como os.name o disk.used_percent"),
            value: { type: ["string", "number", "boolean"], description: "Valor corto. En service: active, inactive o failed. En risk: el resumen" },
            source: str("Tool que lo produjo, ej. debug"),
            severity: oneOf(SEVERITIES, "Solo para risk.*"),
            status: oneOf(RISK_STATUS, "Solo para risk.*. Para cerrar un riesgo, repetí su key con resolved"),
            port: str("Solo para service.*: puerto en el que escucha"),
            ttl_days: { type: "number", description: "Días de vigencia. Omitir para usar el valor por tipo" },
            confidence: { type: "number", description: "0 a 1 (default: 0.9)" },
            observed_at: str("ISO 8601 (default: ahora)"),
            entity: str("Default: el host. Ej. cluster:<nombre>"),
            evidence: str("Fragmento de salida que lo respalda"),
          },
          required: ["key", "value", "source"],
          additionalProperties: false,
        },
      },
    },
    ["host", "observations"],
  ),
  async execute(input) {
    const p = await writeObservations(required(input.host, "host"), input.observations);
    const conflicts = detectConflicts(p);
    return [
      `Guardado en ${p.host}: ${p.services.length} servicios, ${p.ports.length} puertos, ${p.facts.length} facts, ${p.known_risks.length} riesgos.`,
      ...(conflicts.length ? ["Conflictos:", ...conflicts.map((c) => `  [${c.severity}] ${c.description}`)] : []),
    ].join("\n");
  },
};

const stale: ToolDef = {
  name: "memory-stale",
  description: "Lista los datos vencidos de un servidor, con la fecha en que vencieron.",
  input: schema({ host }, ["host"]),
  async execute(input) {
    const p = await loadProfile(required(input.host, "host"));
    if (!p) return noProfile(input.host);
    const rows = detectStale(p);
    return rows.length
      ? [`Vencidos en ${p.host} (${rows.length}):`, ...rows.map((r) => `  ${r.key} = ${r.value} (venció ${r.expired_since})`)].join("\n")
      : `Sin datos vencidos en ${p.host}.`;
  },
};

const conflicts: ToolDef = {
  name: "memory-conflicts",
  description:
    "Detecta contradicciones en la memoria de un servidor: servicio activo con puerto cerrado, riesgos abiertos que ya se resolvieron o que vencieron sin revalidar.",
  input: schema({ host }, ["host"]),
  async execute(input) {
    const p = await loadProfile(required(input.host, "host"));
    if (!p) return noProfile(input.host);
    const rows = detectConflicts(p);
    return rows.length
      ? [`Conflictos en ${p.host} (${rows.length}):`, ...rows.map((c) => `  [${c.severity}] ${c.description}`)].join("\n")
      : `Sin conflictos en ${p.host}.`;
  },
};

const compact: ToolDef = {
  name: "memory-compact",
  description:
    "Mantenimiento: reconstruye el perfil de un servidor con las observaciones de todas las semanas. Con prune elimina facts y riesgos resueltos con más de 90 días de vencidos; usalo solo si el usuario lo pide.",
  input: schema({ host, prune: bool("Eliminar lo vencido hace más de 90 días (default: false)") }, ["host"]),
  execute: (input) => compactHost(required(input.host, "host"), input.prune === true),
};

// member-of, hosts y runs-on ya se usan en la memoria existente.
const RELATIONS = ["proxea-a", "depende-de", "conecta-a", "balancea-a", "es-clon-de", "member-of", "hosts", "runs-on"] as const;

const relation: ToolDef = {
  name: "memory-relation",
  description: "Registra (add) o lista (list) relaciones entre servidores, clusters y servicios.",
  input: schema(
    {
      action: oneOf(["add", "list"], "add o list"),
      host: str("Para list: servidor a consultar"),
      from: str("Para add: origen. Host, o cluster:<nombre> / service:<nombre>"),
      relation: oneOf(RELATIONS, "Para add: tipo de relación"),
      to: str("Para add: destino, con el mismo formato que from"),
    },
    ["action"],
  ),
  async execute(input) {
    if (choice(input.action, ["add", "list"] as const, "list", "action") === "list") {
      const p = await loadProfile(required(input.host, "host"));
      if (!p) return noProfile(input.host);
      return p.relations.length
        ? p.relations.map((r) => `${r.from} —${r.relation}→ ${r.to} (${r.observed_at})`).join("\n")
        : `Sin relaciones registradas para ${p.host}.`;
    }
    const ref = (v: string) => (/^(host|cluster|service):/.test(v) ? v : `host:${v}`);
    const from = ref(required(input.from, "from"));
    const to = ref(required(input.to, "to"));
    const wanted = input.relation === "proxiesa" ? "proxea-a" : required(input.relation, "relation");
    const row = { from, relation: choice(wanted, RELATIONS, "conecta-a", "relation"), to, confidence: 0.9, observed_at: nowIso() };
    const updated: string[] = [];
    for (const e of [from, to].filter((x) => x.startsWith("host:"))) {
      // Solo perfiles existentes: crear uno vacío haría pasar por conocido a un host nunca visto.
      const p = await updateProfile(e, (x) => void (x.relations = mergeRelations(x.relations, [row])), { create: false });
      if (p) updated.push(p.host);
    }
    if (!updated.length) return "ERROR: ninguno de los dos hosts tiene perfil. Corré recon y memory-write primero.";
    return `Relación registrada en ${updated.join(" y ")}: ${from} —${row.relation}→ ${to}`;
  },
};

const eventId = (prefix: string, h: string, id?: string) =>
  sanitizeEntityId(id?.trim() || `${prefix}-${sanitizeEntityId(h)}-${nowIso().slice(0, 10)}-${Date.now().toString(36).slice(-4)}`);

async function saveEvent(dir: string, id: string, record: Record<string, unknown>): Promise<void> {
  const file = path.join(dir, `${id}.toon`);
  await withLock(file, async () => {
    if (existsSync(file)) throw new InputError(`ya existe un registro con id ${id}`);
    await writeToon(file, record);
  });
}

const CHANGE_ACTIONS = ["applied", "rolledback", "in-progress"] as const;

const logChange: ToolDef = {
  name: "memory-log-change",
  description: "Registra un cambio ya aplicado en un servidor con autorización del usuario (reinicio, edición de config, fix).",
  input: schema(
    {
      host,
      summary: str("Qué cambió y por qué"),
      action: oneOf(CHANGE_ACTIONS, "Default: applied"),
      evidence: str("Salida que lo comprueba"),
      id: str("Id propio. Omitir para generarlo"),
    },
    ["host", "summary"],
  ),
  async execute(input) {
    const h = required(input.host, "host");
    const id = eventId("chg", h, input.id);
    await saveEvent(memoryPaths.changes(), id, {
      schema: "sysadmin.change.v1",
      id,
      host: h,
      summary: redactSecrets(required(input.summary, "summary")),
      action: choice(input.action, CHANGE_ACTIONS, "applied", "action"),
      applied_at: nowIso(),
      ...(input.evidence ? { evidence: redactSecrets(input.evidence).slice(0, 5000) } : {}),
    });
    return `Cambio registrado: memoria/events/changes/${id}.toon`;
  },
};

const logIncident: ToolDef = {
  name: "memory-log-incident",
  description: "Registra un incidente diagnosticado en un servidor, esté resuelto o no.",
  input: schema(
    {
      host,
      summary: str("Qué pasó y la causa"),
      severity: oneOf(SEVERITIES, "Default: warning"),
      status: oneOf(RISK_STATUS, "Estado actual del incidente"),
      evidence: str("Salida que lo respalda"),
      opened_at: str("ISO 8601 (default: ahora)"),
      resolved_at: str("ISO 8601 (default: ahora, si status es resolved)"),
      id: str("Id propio. Omitir para generarlo"),
    },
    ["host", "summary", "status"],
  ),
  async execute(input) {
    const h = required(input.host, "host");
    const id = eventId("inc", h, input.id);
    const status = choice(required(input.status, "status"), RISK_STATUS, "open", "status");
    const resolved = input.resolved_at ?? (status === "resolved" ? nowIso() : undefined);
    await saveEvent(memoryPaths.incidents(), id, {
      schema: "sysadmin.incident.v1",
      id,
      host: h,
      severity: choice(input.severity, SEVERITIES, "warning", "severity"),
      summary: redactSecrets(required(input.summary, "summary")),
      status,
      opened_at: input.opened_at ?? nowIso(),
      ...(resolved ? { resolved_at: resolved } : {}),
      ...(input.evidence ? { evidence: redactSecrets(input.evidence).slice(0, 5000) } : {}),
    });
    return `Incidente registrado: memoria/events/incidents/${id}.toon`;
  },
};

/** Repara perfiles, clusters y observaciones escritos a mano. Sin apply solo informa. */
export async function migrate(apply: boolean): Promise<string> {
  const lines: string[] = [];
  const pending: { file: string; rel: string; data: unknown }[] = [];
  const root = path.join(projectRoot(), "memoria");
  for (const dir of [memoryPaths.hosts(), memoryPaths.clusters(), memoryPaths.observations()]) {
    if (!existsSync(dir)) continue;
    for (const f of (await readdir(dir)).filter((x) => x.endsWith(".toon")).sort()) {
      const file = path.join(dir, f);
      const rel = path.relative(root, file);
      try {
        const raw = await readFile(file, "utf-8");
        const { data, repairs } = salvage(raw);
        const next = dir === memoryPaths.hosts() ? normalizeProfile(data, f.slice(0, -5)) : data;
        if (raw.trim() === encode(next as any).trim()) continue;
        pending.push({ file, rel, data: next });
        lines.push(`${rel}: ${repairs.length ? `${repairs.length} reparación(es)` : "solo normalización de formato"}`);
        lines.push(...repairs.map((r) => `    ${redactSecrets(r)}`));
      } catch (e: any) {
        lines.push(`✗ ${rel}: ${e?.message ?? e}. No se toca`);
      }
    }
  }
  if (!pending.length) return ["Nada para migrar.", ...lines].join("\n");
  if (!apply) return [`SIMULACIÓN: ${pending.length} archivo(s) cambiarían. No se escribió nada.`, "", ...lines].join("\n");

  const backup = path.join(projectRoot(), ".backup", `memoria-${nowIso().replace(/[:.]/g, "-")}`);
  for (const p of pending) {
    await mkdir(path.dirname(path.join(backup, p.rel)), { recursive: true });
    await copyFile(p.file, path.join(backup, p.rel));
  }
  for (const p of pending) await writeToon(p.file, p.data);
  return [`Migrados ${pending.length} archivo(s). Originales en ${path.relative(projectRoot(), backup)}/`, "", ...lines].join("\n");
}

const admin: ToolDef = {
  name: "memory",
  description:
    "Administración de la memoria: init crea los directorios; migrate repara archivos TOON escritos a mano. migrate solo simula salvo apply=true, que requiere que el usuario haya visto y aprobado la simulación.",
  input: schema({ action: oneOf(["init", "migrate"], "init o migrate"), apply: bool("Para migrate: escribir los cambios, con backup") }, ["action"]),
  confirm: (input) => (input?.action === "migrate" && input.apply === true ? "migrate" : undefined),
  async execute(input) {
    if (choice(required(input.action, "action"), ["init", "migrate"] as const, "init", "action") === "migrate") return migrate(input.apply === true);
    await ensureMemoryLayout();
    return "Directorios de memoria listos.";
  },
};

export const memoryTools: ToolDef[] = [readContext, write, stale, conflicts, compact, relation, logChange, logIncident, admin];
