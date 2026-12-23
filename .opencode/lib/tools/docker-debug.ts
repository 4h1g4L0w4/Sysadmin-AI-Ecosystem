import { ifAccess, runReport, sec, sshProps } from "../_ssh";
import { safeParam, schema, str, type ToolDef } from "../_tool";

const DETAIL = [
  "Imagen: {{.Config.Image}}",
  "Creado: {{.Created}}",
  "Estado: {{.State.Status}} exit={{.State.ExitCode}} oom={{.State.OOMKilled}} error={{.State.Error}}",
  "Inicio: {{.State.StartedAt}}  Fin: {{.State.FinishedAt}}",
  "Reinicios: {{.RestartCount}}  Politica: {{.HostConfig.RestartPolicy.Name}}",
  "Limites: memoria={{.HostConfig.Memory}} nanocpus={{.HostConfig.NanoCpus}}",
  "Entrypoint: {{json .Config.Entrypoint}}  Cmd: {{json .Config.Cmd}}",
  "Puertos: {{json .NetworkSettings.Ports}}",
  "Redes: {{range $k, $v := .NetworkSettings.Networks}}{{$k}}={{$v.IPAddress}} {{end}}",
  "Montajes: {{range .Mounts}}{{.Source}}:{{.Destination}}({{.Mode}}) {{end}}",
  "Health: {{with index .State \"Health\"}}{{.Status}} fallos={{.FailingStreak}}{{else}}sin healthcheck{{end}}",
].join("\n");

export const dockerDebug: ToolDef = {
  name: "docker-debug",
  description:
    "Diagnóstico de Docker en un servidor por SSH, solo lectura: contenedores, consumo, imágenes, redes, volúmenes y espacio. Con container agrega estado, límites, montajes, healthcheck y logs. De las variables de entorno muestra solo los nombres.",
  input: schema({ ...sshProps, container: str("Nombre o ID del contenedor a inspeccionar") }, ["host"]),
  async execute(input, ctx) {
    const c = input.container ? safeParam(input.container, "container", /^[a-zA-Z0-9][\w.\-]*$/) : undefined;
    const script = c
      ? [
          sec(`CONTENEDOR: ${c}`, `docker inspect --format '${DETAIL}' '${c}'`),
          // Los valores se descartan en el servidor: nunca viajan ni llegan al modelo.
          sec("VARIABLES DE ENTORNO (solo nombres)", `docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' '${c}' | sed 's/=.*//' | sort | tr '\\n' ' '; echo`),
          sec("CONSUMO", `docker stats --no-stream '${c}'`),
          sec("LOGS (ultimas 80)", `docker logs --tail 80 --timestamps '${c}'`),
        ]
      : [
          sec("CONTENEDORES", `docker ps -a --format 'table {{.Names}}\t{{.Image}}\t{{.Status}}\t{{.Ports}}'`),
          sec("CONSUMO", `docker stats --no-stream --format 'table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}\t{{.MemPerc}}\t{{.PIDs}}'`),
          sec("ESPACIO", `docker system df`),
          sec("IMAGENES", `docker images | head -40`),
          sec("REDES", `docker network ls`),
          sec("VOLUMENES", `docker volume ls | head -40`),
        ];
    return runReport(input, ifAccess("DOCKER", "docker ps -q", script.join("\n")), { label: c ? `docker-debug ${c}` : "docker-debug", ...ctx });
  },
};
