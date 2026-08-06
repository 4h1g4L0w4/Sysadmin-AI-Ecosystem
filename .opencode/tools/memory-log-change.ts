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

const VALID_ACTIONS = ["applied", "rolledback", "in-progress"] as const;

export default tool({
  description:
    "Log a change applied on a remote host (restart, config edit, fix). Writes memoria/events/changes/<id>.toon with schema sysadmin.change.v1. Use AFTER the user authorized and you applied a change.",
  args: {
    host: tool.schema.string().describe("Affected hostname or IP"),
    summary: tool.schema.string().describe("What changed (short)"),
    action: tool.schema
      .string()
      .optional()
      .describe("applied | rolledback | in-progress (default: applied)"),
    evidence: tool.schema
      .string()
      .optional()
      .describe("Optional command output / proof (secrets redacted)"),
    id: tool.schema
      .string()
      .optional()
      .describe("Optional custom id (default: chg-<host>-<date>)"),
  },
  async execute(args) {
    if (!args.host?.trim()) return "ERROR: 'host' is required";
    if (!args.summary?.trim()) return "ERROR: 'summary' is required";

    const action = (args.action || "applied").toLowerCase();
    if (!VALID_ACTIONS.includes(action as (typeof VALID_ACTIONS)[number])) {
      return `ERROR: invalid action '${action}'. Valid: ${VALID_ACTIONS.join(", ")}`;
    }

    await ensureMemoryLayout();

    const safeHost = sanitizeEntityId(args.host);
    const day = nowIso().slice(0, 10);
    const id =
      args.id?.trim() ||
      `chg-${safeHost}-${day}-${Date.now().toString(36).slice(-4)}`;
    const safeId = sanitizeEntityId(id);

    const record = {
      schema: "sysadmin.change.v1",
      id: safeId,
      host: args.host.trim(),
      summary: args.summary.trim(),
      action,
      applied_at: nowIso(),
      ...(args.evidence
        ? { evidence: redactSecrets(args.evidence).slice(0, 5000) }
        : {}),
    };

    const filePath = path.join(memoryPaths.changes(), `${safeId}.toon`);
    await writeToonFile(filePath, record);

    return `Change logged: ${safeId}\n  host: ${record.host}\n  action: ${action}\n  file: memoria/events/changes/${safeId}.toon`;
  },
});
