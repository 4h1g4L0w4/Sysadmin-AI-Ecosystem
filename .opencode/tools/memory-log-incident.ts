import { tool } from "@opencode-ai/plugin";
import path from "path";
import {
  ensureMemoryLayout,
  memoryPaths,
  nowIso,
  redactSecrets,
  sanitizeEntityId,
  writeToonFile,
} from "../lib/_memory";

const VALID_SEVERITY = ["critical", "warning", "info"] as const;
const VALID_STATUS = ["open", "resolved", "mitigated"] as const;

export default tool({
  description:
    "Log an incident for a host (outage, degradation, resolved issue). Writes memoria/events/incidents/<id>.toon with schema sysadmin.incident.v1. Use when a problem was diagnosed and/or resolved.",
  args: {
    host: tool.schema.string().describe("Affected hostname or IP"),
    summary: tool.schema.string().describe("Short incident description"),
    severity: tool.schema
      .string()
      .optional()
      .describe("critical | warning | info (default: warning)"),
    status: tool.schema
      .string()
      .optional()
      .describe("open | resolved | mitigated (default: resolved)"),
    evidence: tool.schema
      .string()
      .optional()
      .describe("Optional diagnostic snippet (secrets redacted)"),
    opened_at: tool.schema
      .string()
      .optional()
      .describe("ISO 8601 when incident started (default: now)"),
    resolved_at: tool.schema
      .string()
      .optional()
      .describe("ISO 8601 when resolved (default: now if status is resolved/mitigated)"),
    id: tool.schema
      .string()
      .optional()
      .describe("Optional custom id (default: inc-<host>-<date>)"),
  },
  async execute(args) {
    if (!args.host?.trim()) return "ERROR: 'host' is required";
    if (!args.summary?.trim()) return "ERROR: 'summary' is required";

    const severity = (args.severity || "warning").toLowerCase();
    if (!VALID_SEVERITY.includes(severity as (typeof VALID_SEVERITY)[number])) {
      return `ERROR: invalid severity '${severity}'. Valid: ${VALID_SEVERITY.join(", ")}`;
    }

    const status = (args.status || "resolved").toLowerCase();
    if (!VALID_STATUS.includes(status as (typeof VALID_STATUS)[number])) {
      return `ERROR: invalid status '${status}'. Valid: ${VALID_STATUS.join(", ")}`;
    }

    await ensureMemoryLayout();

    const safeHost = sanitizeEntityId(args.host);
    const day = nowIso().slice(0, 10);
    const id =
      args.id?.trim() ||
      `inc-${safeHost}-${day}-${Date.now().toString(36).slice(-4)}`;
    const safeId = sanitizeEntityId(id);
    const opened = args.opened_at?.trim() || nowIso();
    const resolved =
      args.resolved_at?.trim() ||
      (status === "resolved" || status === "mitigated" ? nowIso() : undefined);

    const record: Record<string, string> = {
      schema: "sysadmin.incident.v1",
      id: safeId,
      host: args.host.trim(),
      severity,
      summary: args.summary.trim(),
      status,
      opened_at: opened,
    };
    if (resolved) record.resolved_at = resolved;
    if (args.evidence) {
      record.evidence = redactSecrets(args.evidence).slice(0, 5000);
    }

    const filePath = path.join(memoryPaths.incidents(), `${safeId}.toon`);
    await writeToonFile(filePath, record);

    return `Incident logged: ${safeId}\n  host: ${record.host}\n  severity: ${severity}\n  status: ${status}\n  file: memoria/events/incidents/${safeId}.toon`;
  },
});
