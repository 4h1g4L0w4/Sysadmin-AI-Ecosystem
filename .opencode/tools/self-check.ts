import { tool } from "@opencode-ai/plugin";
import { existsSync, readdirSync, readFileSync, statSync } from "fs";
import path from "path";
import { projectRoot } from "../lib/_root";

const ROOT = projectRoot();

function ok(label: string, detail?: string): string {
  return `  ✓ ${label}${detail ? ` (${detail})` : ""}`;
}

function fail(label: string, detail?: string): string {
  return `  ✗ ${label}${detail ? ` — ${detail}` : ""}`;
}

function warn(label: string, detail?: string): string {
  return `  ⚠ ${label}${detail ? ` — ${detail}` : ""}`;
}

export default tool({
  description:
    "Verify the Sysadmin AI Ecosystem setup. Checks SSH keys, memory layout, tools in .opencode/tools/, skills, and schemas. Run on ecosystem errors or when the user asks — not on every chat start.",
  args: {},
  async execute() {
    const lines: string[] = [];
    lines.push(`=== Sysadmin AI Ecosystem — Self Check ===`);
    lines.push(`Project root: ${ROOT}`);
    lines.push("");

    let issues = 0;
    let warnings = 0;

    lines.push(`--- Configuration ---`);
    const configPath = path.join(ROOT, "opencode.json");
    let config: any = null;
    if (existsSync(configPath)) {
      try {
        config = JSON.parse(readFileSync(configPath, "utf-8"));
        const legacyPlugins = (config.plugin || []).filter((p: string) =>
          String(p).includes("ts-tools") || String(p).includes("/tools/"),
        );
        if (legacyPlugins.length > 0) {
          lines.push(
            warn(
              "opencode.json plugin[]",
              `${legacyPlugins.length} tool path(s) still listed as plugins — tools load from .opencode/tools/ automatically; remove them from plugin[]`,
            ),
          );
          warnings++;
        } else {
          lines.push(ok("opencode.json", "no legacy tool plugins"));
        }
      } catch {
        lines.push(fail("opencode.json", "invalid JSON"));
        issues++;
      }
    } else {
      lines.push(fail("opencode.json", "not found"));
      issues++;
    }

    const envPath = path.join(ROOT, ".env");
    lines.push(existsSync(envPath) ? ok(".env present") : ok(".env", "optional, not found"));

    lines.push("");
    lines.push(`--- SSH Keys ---`);
    const sshDir = path.join(ROOT, "ssh-keys");
    if (existsSync(sshDir)) {
      const entries = readdirSync(sshDir);
      const keys = entries.filter((f) => !f.endsWith(".pub") && !f.startsWith("."));
      const pubs = entries.filter((f) => f.endsWith(".pub"));
      if (keys.length > 0) {
        lines.push(ok(`ssh-keys/`, `${keys.length} private key(s): ${keys.join(", ")}`));
      } else {
        lines.push(fail("ssh-keys/", "no private keys found"));
        issues++;
      }
      if (pubs.length > 0) lines.push(ok(`  public keys: ${pubs.join(", ")}`));
    } else {
      lines.push(fail("ssh-keys/ directory", "not found"));
      issues++;
    }

    const knownHosts = path.join(ROOT, ".ssh_known_hosts");
    if (existsSync(knownHosts)) lines.push(ok(".ssh_known_hosts"));
    else {
      lines.push(warn(".ssh_known_hosts", "not created yet (after first SSH)"));
      warnings++;
    }

    lines.push("");
    lines.push(`--- TOON Memory ---`);
    const memDirs: [string, string][] = [
      ["entities/hosts/", path.join(ROOT, "memoria", "entities", "hosts")],
      ["entities/services/", path.join(ROOT, "memoria", "entities", "services")],
      ["entities/clusters/", path.join(ROOT, "memoria", "entities", "clusters")],
      ["events/observations/", path.join(ROOT, "memoria", "events", "observations")],
      ["events/incidents/", path.join(ROOT, "memoria", "events", "incidents")],
      ["events/changes/", path.join(ROOT, "memoria", "events", "changes")],
      ["events/audit/", path.join(ROOT, "memoria", "events", "audit")],
      ["views/host-context/", path.join(ROOT, "memoria", "views", "host-context")],
      ["schemas/", path.join(ROOT, "memoria", "schemas")],
    ];
    for (const [label, dir] of memDirs) {
      if (existsSync(dir)) {
        lines.push(ok(`memoria/${label}`, `${readdirSync(dir).length} file(s)`));
      } else {
        lines.push(fail(`memoria/${label}`, "directory not found"));
        issues++;
      }
    }

    const requiredSchemas = [
      "host-profile.v1.toon",
      "host-context.v1.toon",
      "observation.v1.toon",
      "incident.v1.toon",
      "change.v1.toon",
    ];
    const schemaDir = path.join(ROOT, "memoria", "schemas");
    if (existsSync(schemaDir)) {
      for (const s of requiredSchemas) {
        if (existsSync(path.join(schemaDir, s))) lines.push(ok(`schema ${s}`));
        else {
          lines.push(fail(`schema ${s}`, "missing"));
          issues++;
        }
      }
    }

    lines.push("");
    lines.push(`--- Tools (.opencode/tools/) ---`);
    const toolDir = path.join(ROOT, ".opencode", "tools");
    const diskTools: string[] = [];
    if (existsSync(toolDir)) {
      for (const f of readdirSync(toolDir).sort()) {
        if (!f.endsWith(".ts") && !f.endsWith(".js")) continue;
        if (f.startsWith("_")) {
          lines.push(fail(f, "helper in tools/ — move to .opencode/lib/ (would register as tool)"));
          issues++;
          continue;
        }
        diskTools.push(f);
        lines.push(ok(f.replace(/\.ts$/, ""), "auto-discovered"));
      }
    } else {
      lines.push(fail(".opencode/tools/", "directory not found"));
      issues++;
    }

    const libDir = path.join(ROOT, ".opencode", "lib");
    if (existsSync(libDir)) {
      const libs = readdirSync(libDir).filter((f) => f.endsWith(".ts"));
      lines.push(ok(".opencode/lib/", `${libs.length} helper(s): ${libs.join(", ")}`));
    } else {
      lines.push(fail(".opencode/lib/", "missing helpers"));
      issues++;
    }

    const staleTsTools = path.join(ROOT, ".opencode", "ts-tools");
    if (existsSync(staleTsTools) && readdirSync(staleTsTools).length > 0) {
      lines.push(warn(".opencode/ts-tools/", "legacy dir still present — tools should live in .opencode/tools/"));
      warnings++;
    }

    lines.push("");
    lines.push(`--- Skills ---`);
    const skillDir = path.join(ROOT, ".opencode", "skills");
    const diskSkills: string[] = [];
    if (existsSync(skillDir)) {
      for (const d of readdirSync(skillDir).sort()) {
        const full = path.join(skillDir, d);
        if (!statSync(full).isDirectory()) continue;
        if (existsSync(path.join(full, "SKILL.md"))) {
          diskSkills.push(d);
          lines.push(ok(d));
        } else {
          lines.push(fail(d, "no SKILL.md"));
          issues++;
        }
      }
    } else {
      lines.push(fail(".opencode/skills/", "not found"));
      issues++;
    }

    lines.push("");
    lines.push(`--- Dependencies ---`);
    if (existsSync(path.join(ROOT, ".opencode", "package.json"))) {
      lines.push(ok(".opencode/package.json"));
    } else {
      lines.push(fail(".opencode/package.json", "not found"));
      issues++;
    }
    if (existsSync(path.join(ROOT, ".opencode", "node_modules", "@toon-format", "toon"))) {
      lines.push(ok("@toon-format/toon installed"));
    } else {
      lines.push(fail("@toon-format/toon", "run: cd .opencode && npm install"));
      issues++;
    }
    if (existsSync(path.join(ROOT, ".opencode", "node_modules", "@opencode-ai", "plugin"))) {
      lines.push(ok("@opencode-ai/plugin installed"));
    } else {
      lines.push(fail("@opencode-ai/plugin", "run: cd .opencode && npm install"));
      issues++;
    }

    lines.push("");
    lines.push(`--- Workflow ---`);
    lines.push(existsSync(path.join(ROOT, "AGENTS.md")) ? ok("AGENTS.md") : fail("AGENTS.md", "missing"));
    if (!existsSync(path.join(ROOT, "AGENTS.md"))) issues++;

    const commandsDir = path.join(ROOT, ".opencode", "commands");
    if (existsSync(commandsDir)) {
      const cmds = readdirSync(commandsDir).filter((f) => f.endsWith(".md"));
      lines.push(ok(".opencode/commands/", `${cmds.length} command(s)`));
    } else {
      lines.push(warn(".opencode/commands/", "none"));
      warnings++;
    }

    lines.push("");
    lines.push(
      `Result: ${diskTools.length} tools, ${diskSkills.length} skills — ${issues} issue(s), ${warnings} warning(s)`,
    );
    if (issues > 0) lines.push(`Action: fix issues above before diagnosing remote hosts.`);

    return lines.join("\n");
  },
});
