import { ifHas, runReport, sec, sshProps } from "../_ssh";
import { schema, type ToolDef } from "../_tool";

const version = (label: string, bin: string, cmd: string) =>
  ifHas(bin, `echo "${label}: $(${cmd} 2>&1 | head -1)"`, ":");

export const recon: ToolDef = {
  name: "recon",
  description:
    "Inventario de un servidor Linux por SSH, solo lectura: SO, servicios, puertos, contenedores, pods, runtimes, configs de proxy y directorios de aplicaciones. Usala con un servidor nuevo o ante '¿qué hay en este host?'. Para diagnosticar una falla usá debug.",
  input: schema({ ...sshProps }, ["host"]),
  async execute(input, ctx) {
    const script = [
      sec("SO", `cat /etc/os-release`, `uname -a`, `echo "CPU: $(nproc) nucleos"`, `free -h | head -2`, `df -hT -x tmpfs -x devtmpfs -x overlay`),
      sec("SERVICIOS ACTIVOS", `systemctl list-units --type=service --state=running --no-pager --no-legend | head -60`),
      sec("PUERTOS TCP", `ss -tlnp`),
      sec("PUERTOS UDP", `ss -ulnp`),
      sec("DOCKER", ifHas("docker", `docker ps -a --format 'table {{.Names}}\t{{.Image}}\t{{.Status}}\t{{.Ports}}'`)),
      sec("PODMAN", ifHas("podman", `podman ps -a`)),
      sec("KUBERNETES", ifHas("kubectl", `kubectl --request-timeout=10s get pods --all-namespaces -o wide`)),
      sec(
        "RUNTIMES",
        version("Node", "node", "node --version"),
        version("Python", "python3", "python3 --version"),
        version("Go", "go", "go version"),
        version("Java", "java", "java -version"),
        version("PHP", "php", "php --version"),
        version("nginx", "nginx", "nginx -v"),
        version("PostgreSQL", "psql", "psql --version"),
        version("MySQL", "mysql", "mysql --version"),
        version("Redis", "redis-server", "redis-server --version"),
      ),
      sec(
        "CONFIG DE PROXIES",
        `for d in /etc/nginx/sites-enabled /etc/nginx/conf.d /etc/apache2/sites-enabled /etc/httpd/conf.d /etc/caddy /etc/haproxy /etc/traefik; do [ -d "$d" ] && echo "--- $d" && ls "$d"; done; true`,
      ),
      sec("DIRECTORIOS DE APLICACIONES", `for d in /var/www /opt /srv /home; do [ -d "$d" ] && echo "--- $d" && ls -la "$d" | head -15; done; true`),
      sec(
        "HEALTH CHECKS LOCALES",
        ifHas(
          "curl",
          `for u in 80/health 80/healthz 3000/health 3000/api/health 5000/health 8080/health 8080/actuator/health; do c=$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "http://localhost:$u"); [ "$c" != "000" ] && echo "http://localhost:$u -> $c"; done; true`,
        ),
      ),
    ].join("\n");
    return runReport(input, script, { label: "recon", timeoutMs: 90_000, ...ctx });
  },
};
