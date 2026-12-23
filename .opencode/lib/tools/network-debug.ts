import { ifHas, runReport, sec, sshProps } from "../_ssh";
import { choice, int, oneOf, safeParam, safePort, schema, str, type ToolDef } from "../_tool";

const TESTS = ["all", "ping", "dns", "traceroute", "mtr", "http", "ports"] as const;

export const networkDebug: ToolDef = {
  name: "network-debug",
  description:
    "Prueba la conectividad DESDE un servidor (host) HACIA un destino (target) por SSH, solo lectura: DNS, ping, ruta, HTTP y puertos TCP. Usala ante 'no llega', 'no resuelve' o sospecha de firewall. Para certificados usá ssl-check.",
  input: schema(
    {
      ...sshProps,
      host: str("Servidor desde el que se prueba (se entra por SSH)"),
      target: str("Hostname o IP de destino"),
      targetPort: int("Puerto TCP de destino a probar"),
      test: oneOf(TESTS, "Prueba a correr (default: all)"),
    },
    ["host", "target"],
  ),
  async execute(input, ctx) {
    const t = safeParam(input.target, "target");
    const tp = input.targetPort === undefined ? undefined : safePort(input.targetPort, "targetPort");
    const test = choice(input.test, TESTS, "all", "test");
    const want = (name: (typeof TESTS)[number]) => test === "all" || test === name;
    const probe = (p: string) =>
      `if timeout 3 bash -c "exec 3<>/dev/tcp/${t}/${p}" 2>/dev/null; then echo "${t}:${p} ABIERTO"; else echo "${t}:${p} cerrado o filtrado"; fi`;
    const curl = (scheme: string, p: number) =>
      `curl -sS -o /dev/null --max-time 8 -w '${scheme} ${p} -> %{http_code} en %{time_total}s (%{remote_ip})\\n' '${scheme}://${t}:${p}/'`;

    const script = [
      sec("ORIGEN", `echo "$(hostname): $(hostname -I)"`, `ip route | head -5`),
      want("dns") &&
        sec(
          "DNS",
          `echo "Resolucion del sistema (incluye /etc/hosts):"; getent ahosts '${t}' | awk '{print $1}' | sort -u; grep -v '^#' /etc/resolv.conf`,
          ifHas("dig", `echo "dig:"; dig +short +time=3 +tries=1 '${t}'`),
        ),
      want("ping") && sec("PING", `ping -c 4 -W 3 '${t}'`),
      want("http") && sec("HTTP", ...(tp ? [curl("http", tp), curl("https", tp)] : [curl("http", 80), curl("https", 443)])),
      want("ports") &&
        sec("PUERTOS TCP", ...(tp ? [probe(String(tp))] : [`for p in 22 80 443 3000 5432 6379 8080 8443; do ${probe("$p")}; done`])),
      want("traceroute") && sec("TRACEROUTE", ifHas("traceroute", `timeout 30 traceroute -n -q 1 -w 2 -m 15 '${t}'`)),
      want("mtr") && sec("MTR", ifHas("mtr", `timeout 30 mtr -r -c 5 -n '${t}'`)),
    ].filter(Boolean);
    return runReport(input, script.join("\n"), { label: `network-debug ${t}`, timeoutMs: 150_000, ...ctx });
  },
};
