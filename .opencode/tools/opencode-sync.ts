import { tool } from "@opencode-ai/plugin";
import { execFileSync } from "child_process";
import { existsSync, readdirSync, statSync } from "fs";
import path from "path";
import { projectRoot } from "../lib/_root";
import { sanitizeParam } from "../lib/_ssh";

export default tool({
  description:
    "Health-check tools layout after git pull. Tools auto-load from .opencode/tools/ (no opencode.json plugin registry). Reports helpers wrongly placed in tools/, missing lib/, and optional git pull.",
  args: {
    pull: tool.schema
      .boolean()
      .optional()
      .describe("Ejecutar git pull --ff-only antes de escanear (default: false)"),
    branch: tool.schema
      .string()
      .optional()
      .describe("Rama para git pull (default: main)"),
  },
  async execute(args) {
    const pull = args.pull ?? false;
    let branch = args.branch || "main";
    branch = sanitizeParam(branch, "branch");
    if (branch.startsWith("ERROR:")) return branch;
    const ROOT = projectRoot();
    const lines: string[] = [];
    lines.push("=== Sync Tools Layout ===");
    lines.push(`Project: ${ROOT}`);
    lines.push("");

    if (pull) {
      lines.push("--- Git pull ---");
      try {
        execFileSync("git", ["--version"], { cwd: ROOT, stdio: "pipe" });
        const status = execFileSync("git", ["status", "--porcelain"], {
          cwd: ROOT,
          stdio: "pipe",
        })
          .toString()
          .trim();
        if (status.length > 0) {
          lines.push("  ⚠ Working tree has uncommitted changes — skipping pull");
        } else {
          const result = execFileSync("git", ["pull", "origin", branch, "--ff-only"], {
            cwd: ROOT,
            stdio: "pipe",
            timeout: 30000,
          })
            .toString()
            .trim();
          lines.push(`  ✓ ${result || "Already up to date"}`);
        }
      } catch (e: any) {
        const msg = e.stderr?.toString().trim() || e.message || "unknown error";
        lines.push(`  ⚠ Git pull failed: ${msg}`);
      }
      lines.push("");
    }

    lines.push("--- .opencode/tools/ (auto-discovered) ---");
    const toolDir = path.join(ROOT, ".opencode", "tools");
    const tools: string[] = [];
    const badHelpers: string[] = [];
    if (existsSync(toolDir)) {
      for (const f of readdirSync(toolDir).sort()) {
        if (!f.endsWith(".ts") && !f.endsWith(".js")) continue;
        if (f.startsWith("_")) badHelpers.push(f);
        else tools.push(f);
      }
    }
    lines.push(`  Tools: ${tools.length}`);
    for (const t of tools) lines.push(`    • ${t.replace(/\.ts$/, "")}`);
    if (badHelpers.length) {
      lines.push(`  ✗ Helpers in tools/ (move to lib/): ${badHelpers.join(", ")}`);
    }

    lines.push("");
    lines.push("--- .opencode/lib/ ---");
    const libDir = path.join(ROOT, ".opencode", "lib");
    if (existsSync(libDir)) {
      const libs = readdirSync(libDir).filter((f) => f.endsWith(".ts"));
      lines.push(`  ✓ ${libs.length} helper(s): ${libs.join(", ")}`);
    } else {
      lines.push("  ✗ missing");
    }

    lines.push("");
    lines.push("--- Skills ---");
    const skillDir = path.join(ROOT, ".opencode", "skills");
    let skillCount = 0;
    if (existsSync(skillDir)) {
      for (const d of readdirSync(skillDir)) {
        const sp = path.join(skillDir, d, "SKILL.md");
        if (statSync(path.join(skillDir, d)).isDirectory() && existsSync(sp)) skillCount++;
      }
    }
    lines.push(`  ${skillCount} skill(s)`);

    const stale = path.join(ROOT, ".opencode", "ts-tools");
    if (existsSync(stale)) {
      lines.push("");
      lines.push("  ⚠ Legacy .opencode/ts-tools/ still exists — remove after confirming tools/ works");
    }

    lines.push("");
    lines.push(
      `Result: ${tools.length} tools auto-load from .opencode/tools/ (no plugin[] registration needed)`,
    );
    if (badHelpers.length) {
      lines.push("Action: move _*.ts helpers from tools/ to lib/");
    }

    return lines.join("\n");
  },
});
