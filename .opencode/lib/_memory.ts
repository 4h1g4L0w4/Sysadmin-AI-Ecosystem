import { createHash } from "crypto";
import { existsSync } from "fs";
import { mkdir, readdir } from "fs/promises";
import path from "path";
import { redactSecrets } from "./_redact";
import { projectRoot } from "./_root";
import { InputError } from "./_tool";
import { readToon, withLock, writeToon } from "./_toon";

/* ── Tipos ──────────────────────────────────────────────────────── */

export type Scalar = string | number | boolean;

interface Provenance {
  source: string;
  observed_at: string;
  confidence: number;
  ttl_days: number;
}

export interface Observation extends Provenance {
  id: string;
  entity: string;
  key: string;
  value: Scalar;
  evidence: string;
}

/** Observación ya validada, con los campos opcionales que solo usa el perfil. */
export interface ObservationInput extends Observation {
  severity?: string;
  status?: string;
  port?: string;
}

export interface ServiceRow extends Provenance {
  name: string;
  status: string;
  enabled: Scalar;
  port: string;
}

export interface PortRow extends Provenance {
  proto: string;
  port: string;
  process: string;
  bind: string;
  state: string;
}

export interface FactRow extends Provenance {
  key: string;
  value: Scalar;
}

export interface RiskRow extends Provenance {
  id: string;
  severity: string;
  summary: string;
  status: string;
}

export interface RelationRow {
  from: string;
  relation: string;
  to: string;
  confidence: number;
  observed_at: string;
}

export interface HostProfile {
  schema: string;
  entity: string;
  host: string;
  hostname?: string;
  last_seen: string;
  roles: string[];
  services: ServiceRow[];
  ports: PortRow[];
  facts: FactRow[];
  known_risks: RiskRow[];
  relations: RelationRow[];
  [extra: string]: unknown;
}

export const SEVERITIES = ["critical", "high", "warning", "low", "info"] as const;
export const RISK_STATUS = ["open", "mitigated", "resolved"] as const;

/* ── Rutas ──────────────────────────────────────────────────────── */

const at = (...p: string[]) => path.join(projectRoot(), "memoria", ...p);

export const memoryPaths = {
  hosts: () => at("entities", "hosts"),
  services: () => at("entities", "services"),
  clusters: () => at("entities", "clusters"),
  observations: () => at("events", "observations"),
  incidents: () => at("events", "incidents"),
  changes: () => at("events", "changes"),
  audit: () => at("events", "audit"),
  views: () => at("views", "host-context"),
  schemas: () => at("schemas"),
};

export async function ensureMemoryLayout(): Promise<void> {
  await Promise.all(Object.values(memoryPaths).map((d) => mkdir(d(), { recursive: true })));
}

/* ── Helpers ────────────────────────────────────────────────────── */

export function sanitizeEntityId(input: string): string {
  const safe = String(input ?? "")
    .trim()
    .toLowerCase()
    .replace(/^host:/, "")
    .replace(/[^a-z0-9@._-]/g, "_")
    .replace(/\.\./g, "_")
    .replace(/^[._-]+/, "")
    .slice(0, 128);
  return safe || "unknown";
}

export const nowIso = () => new Date().toISOString();

/** Semana ISO 8601 en UTC, ej. 2026-W53. */
export function obsWeekKey(date = new Date()): string {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7)); // jueves de la misma semana
  const jan1 = Date.UTC(d.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((d.getTime() - jan1) / 86_400_000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

const slug = (s: string) =>
  s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);

/* ── Normalización ──────────────────────────────────────────────── */

export function normalizeSeverity(value: unknown): string {
  const s = String(value ?? "").toLowerCase();
  return (SEVERITIES as readonly string[]).includes(s) ? s : "warning";
}

export function normalizePortState(value: unknown): string {
  const s = String(value ?? "").toLowerCase();
  return /^(listen|listening|open|true)$/.test(s) ? "listening" : s;
}

/** Lleva cualquier forma vista en perfiles reales al esquema v1. No descarta campos extra. */
export function normalizeProfile(raw: any, host: string): HostProfile {
  const { risks, ...rest } = raw ?? {};
  const list = (v: unknown): any[] => (Array.isArray(v) ? v : []);
  const lastSeen = String(rest.last_seen ?? nowIso());

  const known_risks = [...list(rest.known_risks), ...list(risks)].map((r): RiskRow => {
    if (r.id !== undefined) {
      return { ...r, id: String(r.id), summary: String(r.summary ?? ""), severity: normalizeSeverity(r.severity), status: String(r.status ?? "open").toLowerCase() };
    }
    // Forma escrita a mano: {risk, detail, observed_at}, con el estado dentro del texto.
    const detail = String(r.detail ?? "");
    return {
      id: slug(String(r.risk ?? detail)) || "sin-id",
      severity: "warning",
      summary: `${r.risk ?? ""}: ${detail}`,
      status: /^resuelto/i.test(detail) ? "resolved" : /^mitigado/i.test(detail) ? "mitigated" : "open",
      source: "legacy",
      observed_at: String(r.observed_at ?? lastSeen),
      confidence: 0.8,
      ttl_days: 30,
    };
  });

  return {
    ...rest,
    schema: "sysadmin.host-profile.v1",
    entity: String(rest.entity ?? `host:${host}`),
    host: String(rest.host ?? host),
    last_seen: lastSeen,
    roles: list(rest.roles).map(String),
    services: list(rest.services).map((s) => ({ ...s, name: String(s.name), port: String(s.port ?? "") })),
    ports: list(rest.ports).map((p) => ({ ...p, port: String(p.port), state: normalizePortState(p.state) })),
    facts: list(rest.facts),
    known_risks,
    relations: list(rest.relations),
  };
}

/* ── Acceso a perfiles ──────────────────────────────────────────── */

const profilePath = (id: string) => path.join(memoryPaths.hosts(), `${id}.toon`);

/**
 * Id del perfil para un nombre, hostname o IP. Evita crear un perfil duplicado cuando el
 * usuario nombra por IP a un host guardado con su alias.
 */
export async function resolveHostId(host: string): Promise<string> {
  const id = sanitizeEntityId(host);
  if (existsSync(profilePath(id)) || !existsSync(memoryPaths.hosts())) return id;
  const matches: string[] = [];
  for (const f of await readdir(memoryPaths.hosts())) {
    if (!f.endsWith(".toon")) continue;
    try {
      const p = normalizeProfile(await readToon(path.join(memoryPaths.hosts(), f)), f);
      const ip = p.facts.find((x) => x.key === "host.ip")?.value;
      if (String(p.hostname ?? "").toLowerCase() === id || String(ip ?? "") === id) matches.push(f.slice(0, -5));
    } catch {
      // un perfil ilegible no impide buscar en los demás
    }
  }
  return matches.length === 1 ? matches[0] : id;
}

export async function loadProfile(host: string): Promise<HostProfile | null> {
  const id = await resolveHostId(host);
  const raw = await readToon(profilePath(id));
  return raw ? normalizeProfile(raw, id) : null;
}

/** Lee, modifica y guarda un perfil bajo lock, y regenera su vista. */
export async function updateProfile(
  host: string,
  change: (p: HostProfile) => void,
  { create = true } = {},
): Promise<HostProfile | null> {
  const id = await resolveHostId(host);
  return withLock(profilePath(id), async () => {
    const raw = await readToon(profilePath(id));
    if (!raw && !create) return null;
    const profile = normalizeProfile(raw ?? { host: id }, id);
    change(profile);
    profile.last_seen = nowIso();
    await writeToon(profilePath(id), profile);
    await writeToon(path.join(memoryPaths.views(), `${id}.toon`), buildContext(profile));
    return profile;
  });
}

/* ── Merge ──────────────────────────────────────────────────────── */

type Dated = { observed_at: string; confidence: number };

function mergeBy<T extends Dated>(keyOf: (row: T) => string) {
  return (existing: T[], incoming: T[]): T[] => {
    const map = new Map(existing.map((r) => [keyOf(r), r]));
    for (const row of incoming) {
      const cur = map.get(keyOf(row));
      if (!cur) {
        map.set(keyOf(row), row);
        continue;
      }
      const a = Date.parse(row.observed_at);
      const b = Date.parse(cur.observed_at) || 0;
      if (a > b || (a === b && row.confidence >= cur.confidence)) map.set(keyOf(row), row);
    }
    return [...map.values()];
  };
}

export const mergeServices = mergeBy<ServiceRow>((s) => s.name);
export const mergePorts = mergeBy<PortRow>((p) => `${p.proto}:${p.port}`);
export const mergeFacts = mergeBy<FactRow>((f) => f.key);
export const mergeRisks = mergeBy<RiskRow>((r) => r.id);
export const mergeRelations = mergeBy<RelationRow>((r) => `${r.from}|${r.relation}|${r.to}`);

const SERVICE_STATE = /^(active|inactive|failed|running|stopped|activating|exited|enabled|disabled|unknown)$/i;

/** Cada observación va a una sola tabla: services, ports, known_risks o facts. */
export function applyObservations(p: HostProfile, observations: ObservationInput[]): void {
  const services: ServiceRow[] = [];
  const ports: PortRow[] = [];
  const facts: FactRow[] = [];
  const risks: RiskRow[] = [];

  for (const o of observations) {
    const meta = { source: o.source, observed_at: o.observed_at, confidence: o.confidence, ttl_days: o.ttl_days };
    const port = o.key.match(/^port\.(tcp|udp)\.(\d+)$/);
    if (o.key.startsWith("risk.")) {
      const id = o.key.slice(5);
      const prev = p.known_risks.find((r) => r.id === id);
      risks.push({ id, severity: normalizeSeverity(o.severity ?? prev?.severity), summary: String(o.value), status: o.status ?? "open", ...meta });
    } else if (port) {
      const prev = p.ports.find((x) => x.proto === port[1] && x.port === port[2]);
      ports.push({ proto: port[1], port: port[2], process: prev?.process ?? "", bind: prev?.bind ?? "", state: normalizePortState(o.value), ...meta });
    } else if (o.key.startsWith("service.") && SERVICE_STATE.test(String(o.value))) {
      const name = o.key.slice(8);
      const prev = p.services.find((s) => s.name === name);
      services.push({ name, status: String(o.value), enabled: prev?.enabled ?? "unknown", port: String(o.port ?? prev?.port ?? ""), ...meta });
    } else {
      facts.push({ key: o.key, value: o.value, ...meta });
    }
  }

  p.services = mergeServices(p.services, services);
  p.ports = mergePorts(p.ports, ports);
  p.facts = mergeFacts(p.facts, facts);
  p.known_risks = mergeRisks(p.known_risks, risks);
  if (p.roles.length === 0) p.roles = deriveRoles(p.services);
}

const SERVICE_ROLE: Record<string, string> = {
  nginx: "reverse-proxy", apache2: "reverse-proxy", httpd: "reverse-proxy", caddy: "reverse-proxy",
  traefik: "reverse-proxy", haproxy: "reverse-proxy", docker: "container-host", containerd: "container-host",
  kubelet: "kubernetes-node", "kube-apiserver": "kubernetes-node", postgresql: "database-host",
  mysqld: "database-host", mysql: "database-host", mariadb: "database-host", mongod: "database-host",
  redis: "cache-host", "redis-server": "cache-host", memcached: "cache-host", jenkins: "ci-cd",
  prometheus: "monitoring", grafana: "monitoring", influxdb: "monitoring",
};

export function deriveRoles(services: ServiceRow[]): string[] {
  return [...new Set(services.map((s) => SERVICE_ROLE[s.name]).filter(Boolean))].sort();
}

/* ── Salud, vencidos, conflictos ────────────────────────────────── */

export function assessHealth(p: HostProfile): { health: string; role: string; reason: string } {
  const open = p.known_risks.filter((r) => r.status === "open");
  const critical = open.filter((r) => r.severity === "critical" || r.severity === "high");
  const warning = open.filter((r) => r.severity === "warning");
  const top = critical.length ? critical : warning;
  return {
    health: critical.length ? "critical" : warning.length ? "warning" : "ok",
    role: p.roles.join(" + ") || "unknown",
    reason: top.length ? top.map((r) => r.id).join(", ") : "sin riesgos abiertos",
  };
}

export interface StaleRow {
  key: string;
  value: Scalar;
  observed_at: string;
  ttl_days: number;
  expired_since: string;
}

export function detectStale(p: HostProfile, now = Date.now()): StaleRow[] {
  const rows: (Provenance & { key: string; value: Scalar })[] = [
    ...p.facts,
    ...p.services.map((s) => ({ ...s, key: `service.${s.name}`, value: s.status })),
    ...p.ports.map((x) => ({ ...x, key: `port.${x.proto}.${x.port}`, value: x.state })),
  ];
  return rows.flatMap((r) => {
    const expires = Date.parse(r.observed_at) + r.ttl_days * 86_400_000;
    // Fecha o TTL ilegibles cuentan como vencidos: no se puede afirmar que sigan vigentes.
    if (expires > now) return [];
    const expired_since = Number.isFinite(expires) ? new Date(expires).toISOString() : "desconocido";
    return [{ key: r.key, value: r.value, observed_at: r.observed_at, ttl_days: r.ttl_days, expired_since }];
  });
}

export interface Conflict {
  type: string;
  severity: string;
  description: string;
}

export function detectConflicts(p: HostProfile, now = Date.now()): Conflict[] {
  const out: Conflict[] = [];
  const up = (s: ServiceRow) => /^(active|running)$/i.test(s.status);

  for (const s of p.services.filter((x) => x.port)) {
    const port = p.ports.find((x) => x.port === s.port);
    if (!port || !port.state) continue;
    if (up(s) !== (port.state === "listening")) {
      out.push({
        type: "service_port_mismatch",
        severity: "warning",
        description: `servicio ${s.name} "${s.status}" pero el puerto ${s.port} figura "${port.state}"`,
      });
    }
  }

  for (const r of p.known_risks.filter((x) => x.status === "open")) {
    if (/\b(resuelto|resolved|mitigado)\b/i.test(r.summary)) {
      out.push({ type: "risk_status_mismatch", severity: "info", description: `riesgo ${r.id} está open pero su texto dice que se resolvió o mitigó` });
    }
    if (Date.parse(r.observed_at) + r.ttl_days * 86_400_000 < now) {
      out.push({ type: "risk_not_revalidated", severity: "info", description: `riesgo ${r.id} (${r.severity}) sigue open y venció su TTL: revalidar` });
    }
  }
  return out;
}

/* ── Vista de contexto ──────────────────────────────────────────── */

const TOOL_FOR: [RegExp, string][] = [
  [/^(nginx|apache2|httpd|caddy|traefik|haproxy)$/, "proxy-debug"],
  [/^(docker|containerd)$/, "docker-debug"],
  [/^(kube|k3s)/, "k8s-debug"],
];

export function buildContext(p: HostProfile) {
  const stale = detectStale(p);
  const expired = new Set(stale.map((s) => s.key));
  const summary = assessHealth(p);
  const next = TOOL_FOR.filter(([re]) => p.services.some((s) => re.test(s.name))).map(([, t]) => t);
  if (summary.health !== "ok" || next.length === 0) next.unshift("debug");
  return {
    schema: "sysadmin.host-context.v1",
    entity: p.entity,
    ...(p.hostname ? { hostname: p.hostname } : {}),
    generated_at: nowIso(),
    summary,
    current_services: p.services.map((s) => ({ name: s.name, status: s.status, port: s.port, last_seen: s.observed_at })),
    current_ports: p.ports.map((x) => ({ proto: x.proto, port: x.port, process: x.process ?? "", state: x.state, last_seen: x.observed_at })),
    known_facts: p.facts.filter((f) => !expired.has(f.key)).map((f) => ({ key: f.key, value: f.value })),
    open_risks: p.known_risks
      .filter((r) => r.status !== "resolved")
      .map((r) => ({ id: r.id, severity: r.severity, status: r.status, summary: r.summary, last_seen: r.observed_at })),
    relations: p.relations.map((r) => ({ from: r.from, relation: r.relation, to: r.to })),
    stale_facts: stale,
    recommended_next_tools: next,
  };
}

/* ── Observaciones ──────────────────────────────────────────────── */

/** Métricas que cambian todo el tiempo: nunca valen más de un día, aunque se pida un ttl mayor. */
const USAGE = /usage|used|percent|load|free|available|uptime/;

/** TTL por defecto en días, según la key. */
const TTL_RULES: [RegExp, number][] = [
  [USAGE, 1],
  [/^(hardware|cpu|host)\.|^memory\.total/, 90],
  [/^(os|ssh|proxy|docker\.version|k8s\.version)\b/, 30],
  [/^(security|patch|risk)\./, 7],
  [/^(service|port)\./, 3],
];

export const defaultTtl = (key: string) => TTL_RULES.find(([re]) => re.test(key))?.[1] ?? 7;

const MAX_EVIDENCE = 5_000;

/** Valida y completa. Solo key, value y source son obligatorios. */
export function prepareObservations(input: unknown, host: string): ObservationInput[] {
  let list = input;
  if (typeof list === "string") {
    try {
      list = JSON.parse(list);
    } catch {
      throw new InputError("observations debe ser un array");
    }
  }
  if (!Array.isArray(list) || list.length === 0) throw new InputError("observations debe ser un array no vacío");

  return list.map((o: any, i): ObservationInput => {
    const bad = (msg: string) => new InputError(`observación #${i} (${o?.key ?? "sin key"}): ${msg}`);
    if (typeof o?.key !== "string" || !o.key.trim()) throw bad("falta key");
    if (!["string", "number", "boolean"].includes(typeof o.value)) throw bad("value debe ser string, number o boolean");
    if (typeof o.source !== "string" || !o.source.trim()) throw bad("falta source");
    if (/^(incident|change)\./.test(o.key)) throw bad("usá memory-log-incident o memory-log-change");

    const observed_at = o.observed_at ?? nowIso();
    if (Number.isNaN(Date.parse(observed_at))) throw bad(`observed_at no es ISO 8601: ${observed_at}`);
    const confidence = o.confidence ?? 0.9;
    if (typeof confidence !== "number" || !(confidence >= 0 && confidence <= 1)) throw bad("confidence debe estar entre 0 y 1");
    const asked = o.ttl_days ?? defaultTtl(o.key);
    if (typeof asked !== "number" || !(asked >= 0)) throw bad("ttl_days debe ser un número >= 0");
    const ttl_days = USAGE.test(o.key) && !o.key.startsWith("risk.") ? Math.min(asked, 1) : asked;
    if (o.severity !== undefined && !SEVERITIES.includes(o.severity)) throw bad(`severity: ${SEVERITIES.join(", ")}`);
    if (o.status !== undefined && !RISK_STATUS.includes(o.status)) throw bad(`status: ${RISK_STATUS.join(", ")}`);

    const entity = String(o.entity ?? `host:${host}`);
    const value = typeof o.value === "string" ? redactSecrets(o.value) : o.value;
    const hash = createHash("sha256").update([entity, o.key, value, observed_at].join("|")).digest("hex").slice(0, 10);
    return {
      id: String(o.id ?? `obs-${sanitizeEntityId(host)}-${hash}`),
      entity,
      key: o.key.trim(),
      value,
      source: o.source,
      observed_at,
      confidence,
      ttl_days,
      evidence: redactSecrets(String(o.evidence ?? "")).slice(0, MAX_EVIDENCE),
      ...(o.severity ? { severity: o.severity } : {}),
      ...(o.status ? { status: o.status } : {}),
      ...(o.port !== undefined ? { port: String(o.port) } : {}),
    };
  });
}

const toRow = ({ id, entity, key, value, source, observed_at, confidence, ttl_days, evidence }: Observation): Observation =>
  ({ id, entity, key, value, source, observed_at, confidence, ttl_days, evidence: evidence ?? "" });

/** Agrega a la semana actual. Si el archivo está corrupto falla: nunca lo pisa. */
export async function appendObservations(observations: Observation[]): Promise<number> {
  const file = path.join(memoryPaths.observations(), `${obsWeekKey()}.toon`);
  return withLock(file, async () => {
    const existing = (await readToon<{ observations: Observation[] }>(file))?.observations ?? [];
    const seen = new Set(existing.map((o) => o.id));
    const fresh = observations.filter((o) => !seen.has(o.id));
    if (fresh.length) await writeToon(file, { observations: [...existing, ...fresh].map(toRow) });
    return fresh.length;
  });
}

export async function writeObservations(host: string, input: unknown): Promise<HostProfile> {
  const id = await resolveHostId(host);
  const observations = prepareObservations(input, id);
  await loadProfile(id); // si el perfil es ilegible, falla antes de escribir nada
  await appendObservations(observations);
  const own = observations.filter((o) => sanitizeEntityId(o.entity) === id);
  return (await updateProfile(id, (p) => applyObservations(p, own)))!;
}

/** Reaplica las observaciones de todas las semanas y, si se pide, poda lo muy viejo. */
export async function compactHost(host: string, prune = false): Promise<string> {
  const id = await resolveHostId(host);
  if (!(await loadProfile(id))) return `No hay perfil para ${host}. Corré recon primero.`;
  const files = existsSync(memoryPaths.observations())
    ? (await readdir(memoryPaths.observations())).filter((f) => f.endsWith(".toon")).sort()
    : [];
  const own: Observation[] = [];
  const skipped: string[] = [];
  for (const f of files) {
    try {
      const data = await readToon<{ observations: Observation[] }>(path.join(memoryPaths.observations(), f));
      own.push(...(data?.observations ?? []).filter((o) => sanitizeEntityId(o.entity) === id));
    } catch {
      skipped.push(f);
    }
  }
  const cutoff = Date.now() - 90 * 86_400_000;
  const removed: string[] = [];
  const p = (await updateProfile(id, (profile) => {
    // Las observaciones de riesgo no guardan severidad ni estado: reaplicarlas reabriría riesgos cerrados.
    applyObservations(profile, own.filter((o) => !o.key.startsWith("risk.")));
    if (!prune) return;
    const old = new Set(detectStale(profile).filter((s) => Date.parse(s.expired_since) < cutoff).map((s) => s.key));
    profile.facts = profile.facts.filter((f) => !old.has(f.key) || !removed.push(f.key));
    profile.known_risks = profile.known_risks.filter(
      (r) => r.status !== "resolved" || Date.parse(r.observed_at) >= cutoff || !removed.push(`risk.${r.id}`),
    );
  }))!;
  return [
    `${p.host}: ${own.length} observaciones reaplicadas de ${files.length - skipped.length} semanas.`,
    `${p.services.length} servicios, ${p.ports.length} puertos, ${p.facts.length} facts, ${p.known_risks.length} riesgos.`,
    ...(removed.length ? [`Podados (${removed.length}): ${removed.join(", ")}`] : []),
    ...(skipped.length ? [`⚠ Semanas ilegibles, no incluidas: ${skipped.join(", ")}`] : []),
  ].join("\n");
}
