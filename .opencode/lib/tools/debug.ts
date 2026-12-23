import { runReport, sec, sshProps } from "../_ssh";
import { safeParam, schema, str, type ToolDef } from "../_tool";

/** Sin el propio script de diagnóstico y con líneas acotadas. */
const PS_FILTER = "| grep -v SYSADMIN_BEGIN | cut -c1-220";

/** Junta los mensajes consecutivos que solo difieren en la hora. */
const COLLAPSE = `awk '{m=$0; sub(/^[^ ]+ /,"",m); if (m==p) {n++; next} if (n) print "    (repetido " n " veces mas)"; n=0; p=m; print} END {if (n) print "    (repetido " n " veces mas)"}'`;

export const debug: ToolDef = {
  name: "debug",
  description:
    "Estado general de un servidor Linux por SSH, solo lectura: carga, memoria, disco, inodos, procesos, puertos, servicios fallidos y errores del journal. Usala ante 'está lento', 'está caído', 'tira errores' o cuando no haya una tool más específica. Con service agrega estado y logs de ese servicio.",
  input: schema({ ...sshProps, service: str("Unidad systemd a inspeccionar, ej. 'nginx' o 'postgresql@14-main'") }, ["host"]),
  async execute(input, ctx) {
    const service = input.service ? safeParam(input.service, "service", /^[a-zA-Z0-9_][\w@.:\-]*$/) : undefined;
    const script = [
      sec("SISTEMA", `uname -a`, `uptime`, `grep PRETTY_NAME /etc/os-release`),
      sec("MEMORIA", `free -h`),
      sec("DISCO", `df -hT -x tmpfs -x devtmpfs -x overlay`),
      sec("INODOS (uso >= 50%)", `df -i -x tmpfs -x devtmpfs -x overlay | awk 'NR==1 || $5+0 >= 50'`),
      sec("PROCESOS POR MEMORIA", `ps aux --sort=-%mem ${PS_FILTER} | head -12`),
      sec("PROCESOS POR CPU", `ps aux --sort=-%cpu ${PS_FILTER} | head -8`),
      sec("PUERTOS TCP EN ESCUCHA", `if command -v ss >/dev/null 2>&1; then ss -tlnp; else netstat -tlnp; fi`),
      sec("SERVICIOS FALLIDOS", `systemctl --failed --no-pager`),
      sec("JOURNAL: ERRORES (ultimos 7 dias)", `journalctl -p err --since "7 days ago" -n 400 --no-pager -o short-iso | ${COLLAPSE} | tail -40`),
      ...(service
        ? [
            sec(`SERVICIO: ${service}`, `systemctl status '${service}' --no-pager -l -n 0`),
            sec(`LOGS: ${service} (ultimas 60)`, `journalctl -u '${service}' -n 60 --no-pager -o short-iso`),
          ]
        : []),
    ].join("\n");
    return runReport(input, script, { label: "debug", ...ctx });
  },
};
