import { runRemote, section, sshProps } from "../_ssh";
import { choice, InputError, oneOf, safeParam, schema, str, type ToolDef } from "../_tool";

const PROXIES = ["nginx", "apache", "caddy", "traefik", "haproxy"] as const;
type Proxy = (typeof PROXIES)[number];
const MODES = ["auto", "config", "logs", "full"] as const;

interface Spec {
  /** Binarios posibles según la distribución. */
  bins: string[];
  units: string[];
  config: string[];
  grep: string;
  errorLogs: string[];
  accessLogs: string[];
  version: string;
  test?: string;
}

/** En version y test, $B es el binario encontrado. */
const SPECS: Record<Proxy, Spec> = {
  nginx: {
    bins: ["nginx"],
    units: ["nginx"],
    config: ["/etc/nginx/nginx.conf", "/etc/nginx/sites-enabled", "/etc/nginx/conf.d"],
    grep: "listen|server_name|proxy_pass|upstream|return|location|include",
    errorLogs: ["/var/log/nginx/error.log", "/usr/local/nginx/logs/error.log"],
    accessLogs: ["/var/log/nginx/access.log", "/usr/local/nginx/logs/access.log"],
    version: '"$B" -v',
    test: '"$B" -t',
  },
  apache: {
    bins: ["apache2ctl", "apachectl", "httpd"],
    units: ["apache2", "httpd"],
    config: ["/etc/apache2/sites-enabled", "/etc/apache2/conf-enabled", "/etc/httpd/conf/httpd.conf", "/etc/httpd/conf.d"],
    grep: "VirtualHost|DocumentRoot|ProxyPass|ServerName|ServerAlias|Listen|<Location",
    errorLogs: ["/var/log/apache2/error.log", "/var/log/httpd/error_log"],
    accessLogs: ["/var/log/apache2/access.log", "/var/log/httpd/access_log"],
    version: '"$B" -v',
    test: '"$B" -t; "$B" -S',
  },
  caddy: {
    bins: ["caddy"],
    units: ["caddy"],
    config: ["/etc/caddy/Caddyfile", "/etc/caddy/conf.d"],
    grep: "reverse_proxy|handle|respond|redir|route|tls|^[^[:space:]#].*\\{",
    errorLogs: [],
    accessLogs: [],
    version: '"$B" version',
    test: '"$B" validate --config /etc/caddy/Caddyfile',
  },
  traefik: {
    bins: ["traefik"],
    units: ["traefik"],
    config: ["/etc/traefik/traefik.yml", "/etc/traefik/traefik.yaml", "/etc/traefik/traefik.toml", "/etc/traefik/dynamic"],
    grep: ".",
    errorLogs: [],
    accessLogs: [],
    version: '"$B" version',
  },
  haproxy: {
    bins: ["haproxy"],
    units: ["haproxy"],
    config: ["/etc/haproxy/haproxy.cfg", "/etc/haproxy/conf.d"],
    grep: "frontend|backend|listen|server|bind|mode|timeout",
    errorLogs: ["/var/log/haproxy.log"],
    accessLogs: [],
    version: '"$B" -v',
    test: '"$B" -c -f /etc/haproxy/haproxy.cfg',
  },
};

const quote = (paths: string[]) => paths.map((p) => `'${p}'`).join(" ");

/** Muestra solo el primer log que exista: mezclar el actual con el rotado falsea los conteos. */
const firstLog = (paths: string[], lines: number) =>
  `for f in ${quote(paths)}; do if [ -e "$f" ]; then echo "# $f"; tail -n ${lines} "$f"; break; fi; done`;

export function buildProxyScript(only: Proxy | undefined, override: Partial<Pick<Spec, "config" | "errorLogs" | "accessLogs">> = {}): string {
  const parts = (only ? [only] : [...PROXIES]).map((name) => {
    const s = { ...SPECS[name], ...override };
    const N = name.toUpperCase();
    return [
      `B=""; for b in ${s.bins.join(" ")}; do command -v "$b" >/dev/null 2>&1 && { B="$b"; break; }; done`,
      `U=""; for u in ${s.units.join(" ")}; do systemctl is-active --quiet "$u" 2>/dev/null && { U="$u"; break; }; done`,
      `if [ -n "$B$U" ]; then`,
      `echo "==${N}_FOUND=="; echo "${name}"; [ -n "$U" ] && echo "activo ($U)" || echo "sin unidad systemd activa"`,
      `if [ -n "$B" ]; then echo "==${N}_VERSION=="; ${s.version} 2>&1 | head -2${s.test ? `; echo "==${N}_TEST=="; { ${s.test}; } 2>&1 | head -60` : ""}; fi`,
      `echo "==${N}_CONFIG=="; for c in ${quote(s.config)}; do [ -e "$c" ] && grep -rnE '${s.grep}' "$c" 2>&1 | grep -vE ':[0-9]+:[[:space:]]*#|^[0-9]+:[[:space:]]*#' | head -80; done`,
      `echo "==${N}_ERRORLOG=="; { ${s.errorLogs.length ? firstLog(s.errorLogs, 50) + "; " : ""}journalctl -u '${s.units[0]}' -p warning -n 30 --no-pager -o short-iso; } 2>&1`,
      ...(s.accessLogs.length ? [`echo "==${N}_ACCESS=="; { ${firstLog(s.accessLogs, 1000)}; } 2>&1`] : []),
      `fi`,
    ].join("\n");
  });
  return [
    ...parts,
    `echo "==CONTAINERS=="`,
    `command -v docker >/dev/null 2>&1 && docker ps --format '{{.Names}} ({{.Image}}) {{.Status}}' 2>/dev/null | grep -iE 'nginx|apache|httpd|caddy|traefik|haproxy'`,
    // Los procesos se ven sin acceso a Docker ni a Kubernetes. No se muestran argumentos: pueden traer secretos.
    `echo "==PROCESSES=="`,
    `ps -eo pid=,args= | awk '{b=$2; sub(/:$/,"",b); sub(/.*\\//,"",b); if (b=="nginx" && $3!="master") next; if (b ~ /^(nginx|apache2|httpd|caddy|traefik|haproxy)$/) print $1, b}' | while read -r p b; do case "$(cat /proc/$p/cgroup 2>/dev/null)" in *kubepods*) w="pod de Kubernetes";; *docker*|*containerd*|*libpod*) w="contenedor";; *) w="host";; esac; echo "$b en $w"; done | sort | uniq -c`,
    `echo "==DONE=="`,
  ].join("\n");
}

export function parseConfigTest(lines: string[]): string {
  const text = lines.join("\n");
  if (!text.trim()) return "";
  // Sin root, nginx -t no puede leer certificados o el pid: no dice nada sobre la sintaxis.
  if (/permission denied/i.test(text)) return "no verificable sin root (permission denied)";
  if (/syntax is ok|test is successful|Syntax OK|Configuration file is valid|Valid configuration/i.test(text)) return "válida";
  return "INVÁLIDA o con errores";
}

/** Formato common/combined: "GET /ruta HTTP/1.1" 502 157. El status es el campo tras la request. */
export function summarizeAccess(lines: string[]): string[] {
  const count = { 4: 0, 5: 0 };
  const paths = new Map<string, number>();
  let total = 0;
  for (const line of lines) {
    const m = line.match(/"(?:[A-Z]+) (\S+)[^"]*" (\d{3})(?: |$)/);
    if (!m) continue;
    total++;
    const cls = Number(m[2][0]);
    if (cls !== 4 && cls !== 5) continue;
    count[cls]++;
    const key = `${m[2]} ${m[1].split("?")[0]}`;
    paths.set(key, (paths.get(key) ?? 0) + 1);
  }
  if (!total) return ["sin líneas en formato common/combined"];
  const top = [...paths].sort((a, b) => b[1] - a[1]).slice(0, 8);
  return [`${total} requests | 4xx: ${count[4]} | 5xx: ${count[5]}`, ...top.map(([p, n]) => `  ${n}× ${p}`)];
}

export function formatProxy(out: string, host: string, mode: (typeof MODES)[number]): string {
  const found = PROXIES.filter((p) => section(out, `${p.toUpperCase()}_FOUND`).length);
  const containers = section(out, "CONTAINERS");
  const lines: string[] = [`=== Reverse proxies: ${host} ===`];
  const running = section(out, "PROCESSES").map((l) => l.trim().replace(/^(\d+) (.*)/, "$2 ($1 proceso(s))"));
  if (!found.length) lines.push(running.length ? "No hay proxies instalados en el host, pero sí en ejecución:" : "No se encontraron proxies instalados ni en ejecución.");
  if (running.length) lines.push(...(found.length ? ["Procesos en ejecución:"] : []), ...running.map((l) => `  ${l}`));
  if (running.some((l) => l.includes("Kubernetes"))) lines.push("Los que corren en pods se revisan con k8s-debug.");
  for (const p of found) {
    const get = (s: string) => section(out, `${p.toUpperCase()}_${s}`);
    const add = (title: string, rows: string[], max = Infinity) => {
      if (rows.length) lines.push(`${title}:`, ...rows.slice(-max).map((r) => `  ${r.slice(0, 400)}`));
    };
    lines.push("", `--- ${p}: ${get("FOUND")[1] ?? ""} ---`);
    if (mode === "auto" || mode === "full") {
      if (get("VERSION")[0]) lines.push(`Versión: ${get("VERSION")[0].trim()}`);
      const test = parseConfigTest(get("TEST"));
      if (test) lines.push(`Config: ${test}`);
      if (mode === "full" || (test && test !== "válida")) add("Salida del test", get("TEST"));
    }
    if (mode !== "logs") {
      const cfg = get("CONFIG");
      const max = mode === "auto" ? 40 : Infinity;
      if (cfg.length) lines.push("Configuración:", ...cfg.slice(0, max).map((l) => `  ${l}`));
      if (cfg.length > max) lines.push(`  ... y ${cfg.length - max} líneas más (mode=config)`);
    }
    if (mode !== "config") {
      add("Errores recientes", get("ERRORLOG"), mode === "auto" ? 15 : Infinity);
      const access = get("ACCESS");
      if (access.length) lines.push("Access log:", ...summarizeAccess(access).map((l) => `  ${l}`));
    }
  }
  if (containers.length) {
    lines.push("", "Proxies en contenedores (usá docker-debug con container):", ...containers.map((c) => `  ${c}`));
  }
  return lines.join("\n");
}

const PATH = /^\/[a-zA-Z0-9_@.\/\-]+$/;

export const proxyDebug: ToolDef = {
  name: "proxy-debug",
  description:
    "Diagnóstico de nginx, apache, caddy, traefik y haproxy en un servidor por SSH, solo lectura: test de config, vhosts y upstreams, errores recientes y resumen de 4xx/5xx. Usala ante 502, 504 o cuando un sitio detrás de un proxy no responde.",
  input: schema(
    {
      ...sshProps,
      mode: oneOf(MODES, "auto: resumen (default), config, logs o full"),
      proxy: oneOf(PROXIES, "Limita a un proxy. Omitir para detectar"),
      configPath: str("Archivo o directorio de config no estándar. Requiere proxy"),
      errorLog: str("Ruta del log de errores no estándar. Requiere proxy"),
      accessLog: str("Ruta del access log no estándar. Requiere proxy"),
    },
    ["host"],
  ),
  async execute(input, ctx) {
    const mode = choice(input.mode, MODES, "auto", "mode");
    const only = input.proxy ? choice(input.proxy, PROXIES, "nginx", "proxy") : undefined;
    if (!only && (input.configPath || input.errorLog || input.accessLog)) throw new InputError("las rutas requieren proxy");
    const script = buildProxyScript(only, {
      ...(input.configPath ? { config: [safeParam(input.configPath, "configPath", PATH)] } : {}),
      ...(input.errorLog ? { errorLogs: [safeParam(input.errorLog, "errorLog", PATH)] } : {}),
      ...(input.accessLog ? { accessLogs: [safeParam(input.accessLog, "accessLog", PATH)] } : {}),
    });
    const { stdout, incomplete } = await runRemote(input, script, { label: "proxy-debug", timeoutMs: 90_000, ...ctx });
    return [incomplete, formatProxy(stdout, input.host, mode)].filter(Boolean).join("\n\n");
  },
};
