import { runRemote, section, sshProps } from "../_ssh";
import { choice, oneOf, schema, type ToolDef } from "../_tool";

const MODES = ["summary", "full", "security"] as const;

const rpmScript = (pm: "dnf" | "yum") => {
  // -C usa solo el cache: no descarga metadata ni escribe en el servidor.
  const run = `${pm} -C -q`;
  return [
    `echo "==UPGRADABLE=="; ${run} check-update 2>&1; echo "RC=$?"`,
    `echo "==SECURITY=="; ${run} updateinfo list security 2>/dev/null`,
    `echo "==SIMULATE=="; ${pm} -C upgrade --assumeno 2>/dev/null | grep -E '^ *(Install|Upgrade|Remove|Downgrade) +[0-9]+'`,
    `echo "==HELD=="; ${run} versionlock list 2>/dev/null`,
    `echo "==ORPHANED=="; ${run} list extras 2>/dev/null | grep -v '^Extra'`,
    `echo "==CACHE=="; find /var/cache/${pm} -name repomd.xml -printf '%T@\\n' 2>/dev/null | sort -rn | head -1`,
    `echo "==REBOOT=="`,
    `if command -v needs-restarting >/dev/null 2>&1; then needs-restarting -r >/dev/null 2>&1 && echo NO || echo YES`,
    `else L=$(rpm -q --last kernel-core kernel 2>/dev/null | grep -v 'not installed' | head -1 | awk '{print $1}' | sed -E 's/^kernel(-core)?-//'); [ -z "$L" ] && echo UNKNOWN || { [ "$L" = "$(uname -r)" ] && echo NO || echo YES; }; fi`,
  ].join("\n");
};

export const PATCH_SCRIPT = [
  `echo "OS=$(. /etc/os-release; echo "$PRETTY_NAME")"`,
  `if command -v apt-get >/dev/null 2>&1; then`,
  `echo "PM=apt"`,
  `echo "==UPGRADABLE=="; apt list --upgradable 2>/dev/null`,
  `echo "==SIMULATE=="; apt-get -s dist-upgrade 2>&1 | grep -E '^(Remv|Inst|E:) '`,
  `echo "==HELD=="; apt-mark showhold 2>/dev/null`,
  `echo "==ORPHANED=="; apt list '~o' 2>/dev/null`,
  `echo "==CACHE=="; stat -c %Y /var/lib/apt/periodic/update-success-stamp /var/lib/apt/lists 2>/dev/null | sort -rn | head -1`,
  `echo "==REBOOT=="`,
  // El archivo reboot-required solo lo crean algunos paquetes: si no están, su ausencia no prueba nada.
  `K=$(uname -r); L=$(ls /boot/vmlinuz-*-"$(echo "$K" | sed 's/.*-//')" 2>/dev/null | sed 's|.*/vmlinuz-||' | sort -V | tail -1)`,
  `if [ -f /var/run/reboot-required ] || { [ -n "$L" ] && [ "$L" != "$K" ]; }; then echo YES`,
  `elif [ -e /etc/kernel/postinst.d/unattended-upgrades ] || [ -e /usr/share/update-notifier/notify-reboot-required ]; then echo NO`,
  `elif [ "$L" = "$K" ]; then echo KERNEL_OK; else echo UNKNOWN; fi`,
  `elif command -v dnf >/dev/null 2>&1; then echo "PM=dnf"`,
  rpmScript("dnf"),
  `elif command -v yum >/dev/null 2>&1; then echo "PM=yum"`,
  rpmScript("yum"),
  `else echo "PM=unknown"; fi`,
].join("\n");

export interface PatchInfo {
  pm: string;
  os: string;
  updates: string[];
  security: string[];
  removed: string[];
  removedCount: number;
  held: string[];
  orphaned: string[];
  cacheDays: number | null;
  reboot: "YES" | "NO" | "KERNEL_OK" | "UNKNOWN";
  error?: string;
}

export function parsePatch(out: string, now = Date.now()): PatchInfo {
  const pm = out.match(/^PM=(\w+)/m)?.[1] ?? "unknown";
  const apt = pm === "apt";
  // apt imprime "Listing..." y un paquete por línea "nombre/repo versión arch [...]".
  const aptPkgs = (name: string) => section(out, name).filter((l) => /^\S+\/\S+ /.test(l));
  let updates: string[];
  let security: string[];
  let removed: string[] = [];
  let removedCount = 0;
  let error: string | undefined;

  if (apt) {
    updates = aptPkgs("UPGRADABLE");
    security = updates.filter((l) => /^\S+\/\S*-security/.test(l));
    const sim = section(out, "SIMULATE");
    removed = sim.filter((l) => l.startsWith("Remv ")).map((l) => l.slice(5));
    removedCount = removed.length;
    error = sim.find((l) => l.startsWith("E: "));
  } else {
    const raw = section(out, "UPGRADABLE");
    const rc = raw.find((l) => l.startsWith("RC="))?.slice(3);
    const obsoletes = raw.findIndex((l) => /^Obsoleting/i.test(l));
    updates = (obsoletes === -1 ? raw : raw.slice(0, obsoletes)).filter((l) => /^\S+\.(noarch|x86_64|aarch64|i[3-6]86|ppc64le|s390x)\s+\S+\s+\S+/.test(l));
    security = section(out, "SECURITY").filter((l) => /Sec\.?|security/i.test(l) && /\S+-\S+/.test(l) && !/^(Last|Updating)/.test(l));
    removedCount = Number(section(out, "SIMULATE").map((l) => l.match(/^ *Remove +(\d+)/)?.[1]).find(Boolean) ?? 0);
    // check-update: 0 al día, 100 con updates, 1 error
    if (rc !== "0" && rc !== "100") error = raw.filter((l) => !l.startsWith("RC=")).slice(0, 3).join(" ") || "check-update falló";
  }

  const stamp = Number(section(out, "CACHE")[0]);
  return {
    pm,
    os: out.match(/^OS=(.+)/m)?.[1] ?? "?",
    updates,
    security,
    removed,
    removedCount,
    held: section(out, "HELD").filter((l) => !/^Last metadata/.test(l)),
    orphaned: apt ? aptPkgs("ORPHANED") : section(out, "ORPHANED"),
    cacheDays: stamp ? Math.floor((now / 1000 - stamp) / 86_400) : null,
    reboot: (section(out, "REBOOT")[0] as PatchInfo["reboot"]) ?? "UNKNOWN",
    error,
  };
}

export function formatPatch(i: PatchInfo, host: string, mode: (typeof MODES)[number]): string {
  const max = mode === "full" ? Infinity : 10;
  const block = (title: string, rows: string[]) =>
    rows.length ? ["", `--- ${title} (${rows.length}) ---`, ...rows.slice(0, max).map((r) => `  - ${r}`), ...(rows.length > max ? [`  ... y ${rows.length - max} más (mode=full)`] : [])] : [];
  const cache = i.cacheDays === null ? "antigüedad desconocida" : `de hace ${i.cacheDays} día(s)`;
  const head = [
    `=== Parches: ${host} ===`,
    `${i.os} | ${i.pm}`,
    ...(i.error ? [`⚠ ${i.pm} informó un error, los conteos pueden no ser reales: ${i.error}`] : []),
    `Actualizaciones pendientes: ${i.updates.length} (${i.security.length} de seguridad)`,
    `Índice de paquetes: ${cache}${i.cacheDays === null || i.cacheDays > 7 ? " ⚠ puede haber más updates que no figuran" : ""}`,
  ];
  if (mode === "security") return [...head, ...block("Seguridad", i.security)].join("\n");
  return [
    ...head,
    `Reinicio pendiente: ${{ YES: "SÍ", NO: "no", KERNEL_OK: "no se pudo determinar (el kernel en uso es el último instalado, pero no se puede saber si hay servicios usando librerías viejas)", UNKNOWN: "no se pudo determinar" }[i.reboot]}`,
    `Paquetes que se eliminarían al actualizar: ${i.removedCount}`,
    ...block("Seguridad", i.security),
    ...block("Se eliminarían", i.removed),
    ...block("Retenidos", i.held),
    ...block("Huérfanos", i.orphaned),
    ...(mode === "full" ? block("Actualizables", i.updates) : []),
  ].join("\n");
}

export const patchStatus: ToolDef = {
  name: "patch-status",
  description:
    "Actualizaciones pendientes de un servidor por SSH, solo lectura (apt, dnf, yum): totales, de seguridad, paquetes que se eliminarían, retenidos y reinicio pendiente. Usa el índice ya descargado e informa su antigüedad. Usala ante 'parches', 'updates' o antes de un upgrade.",
  input: schema({ ...sshProps, mode: oneOf(MODES, "summary (default), full: lista completa, security: solo seguridad") }, ["host"]),
  async execute(input, ctx) {
    const mode = choice(input.mode, MODES, "summary", "mode");
    const { stdout, incomplete } = await runRemote(input, PATCH_SCRIPT, { label: "patch-status", timeoutMs: 120_000, ...ctx });
    const info = parsePatch(stdout);
    if (info.pm === "unknown") return ["ERROR: no se detectó apt, dnf ni yum.", incomplete].filter(Boolean).join("\n");
    return [incomplete, formatPatch(info, input.host, mode)].filter(Boolean).join("\n\n");
  },
};
