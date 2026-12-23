import { describe, expect, it } from "vitest";
import { mustAsk } from "../lib/_guard";
import { allTools } from "../lib/tools";

describe("mustAsk", () => {
  it.each(["ssh root@h uptime", "/usr/bin/ssh h", "timeout 5 ssh h", "bash -c 'ssh h id'", "$SSH uptime", "\${SSH207} df", "scp a h:/b", "rsync -a x h:/y", "evil-winrm -i h", "sshpass -e ssh h"])(
    "pide confirmación: %s",
    (cmd) => expect(mustAsk("shell", [cmd])).toBeTruthy(),
  );
  it.each(["ssh-add -l", "ssh-keygen -lf k.pub", "ls ssh-keys", "cat ssh-keys/README", "git status", "cat ssh.log"])("no interviene: %s", (cmd) =>
    expect(mustAsk("shell", [cmd])).toBeUndefined(),
  );
  it("cubre la edición manual de la memoria, pero no los reportes", () => {
    expect(mustAsk("edit", ["memoria/entities/hosts/x.toon"])).toBeTruthy();
    expect(mustAsk("edit", ["/r/memoria/events/changes/x.toon"])).toBeTruthy();
    expect(mustAsk("edit", ["memoria/reports/x.md"])).toBeUndefined();
  });
});

describe("confirm", () => {
  const confirm = (name: string, input: any) => allTools.find((t) => t.name === name)!.confirm?.(input);
  it("solo cuando la acción escribe o descarga", () => {
    expect(confirm("memory", { action: "migrate" })).toBeUndefined();
    expect(confirm("memory", { action: "migrate", apply: true })).toBe("migrate");
    expect(confirm("security-audit", { host: "h" })).toBeUndefined();
    expect(confirm("security-audit", { host: "h", allowDownload: true })).toContain("h");
    expect(confirm("opencode-sync", {})).toBeUndefined();
    expect(confirm("opencode-sync", { pull: true })).toContain("main");
    expect(confirm("debug", { host: "h" })).toBeUndefined();
  });
});
