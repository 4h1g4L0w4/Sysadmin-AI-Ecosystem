import { loadEnv } from "../_env";
import { choice, InputError, int, oneOf, safeParam, safePort, schema, str, type ToolDef } from "../_tool";

const ACTIONS = ["all", "usage", "cameras", "cameras-status"] as const;

const time = (s: number) =>
  s < 60 ? `${s}s` : s < 3600 ? `${Math.round(s / 60)}min` : s < 172_800 ? `${Math.round(s / 3600)}h` : `${Math.round(s / 86_400)}d`;

const bytes = (b: number) =>
  b < 1024 ** 2 ? `${(b / 1024).toFixed(1)} KB` : b < 1024 ** 3 ? `${(b / 1024 ** 2).toFixed(1)} MB` : `${(b / 1024 ** 3).toFixed(1)} GB`;

const has = (v: unknown, f: string) => String(v ?? "").toLowerCase().includes(f);

export const digifort: ToolDef = {
  name: "digifort",
  description:
    "Estado de un servidor Digifort (NVR) por su API HTTP, solo lectura: uso del servidor, cámaras y grabación. Usala ante cámaras caídas o que no graban. Las credenciales salen de .env; no las pidas en el chat.",
  input: schema(
    {
      host: str("IP o hostname del servidor Digifort"),
      port: int("Puerto HTTP (default: 8601)"),
      action: oneOf(ACTIONS, "Qué consultar (default: all)"),
      filter: str("Filtra cámaras por nombre, IP o descripción. Sin filtro lista las que fallan y un resumen"),
    },
    ["host"],
  ),
  async execute(input, ctx) {
    const host = safeParam(input.host, "host");
    const port = input.port === undefined ? 8601 : safePort(input.port, "port");
    const action = choice(input.action, ACTIONS, "all", "action");
    const filter = input.filter ? String(input.filter).trim().toLowerCase() : "";
    const env = loadEnv();
    if (!env.DIGIFORT_USER || !env.DIGIFORT_PASS) throw new InputError("faltan DIGIFORT_USER o DIGIFORT_PASS en .env");

    // La API de Digifort solo acepta credenciales por query string y sobre HTTP: viajan en claro.
    const api = async (endpoint: string) => {
      const q = new URLSearchParams({ AuthUser: env.DIGIFORT_USER, AuthPass: env.DIGIFORT_PASS, ResponseFormat: "JSON" });
      const timeout = AbortSignal.timeout(30_000);
      const res = await fetch(`http://${host}:${port}${endpoint}?${q}`, {
        signal: ctx.signal ? AbortSignal.any([ctx.signal, timeout]) : timeout,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status} en ${endpoint}`);
      return ((await res.json()) as any)?.Response?.Data;
    };
    const cameras = async (endpoint: string): Promise<any[]> => {
      const data = await api(endpoint);
      const list = data?.Cameras ?? data;
      if (!Array.isArray(list)) throw new Error(`respuesta inesperada en ${endpoint}`);
      return list;
    };

    const out = [`=== Digifort ${host}:${port} ===`];
    try {
      if (action === "usage" || action === "all") {
        const d = (await api("/Interface/Server/GetUsage"))?.Stats;
        out.push(
          d
            ? `CPU ${d.Processor}% | memoria del servidor ${bytes(d.ServerMemory)} de ${bytes(d.GlobalMemory)} | conexiones ${d.Connections} | clientes ${d.Clients} | entrada ${((d.InputTraffic * 8) / 1e6).toFixed(1)} Mbps | salida ${((d.OutputTraffic * 8) / 1e6).toFixed(1)} Mbps`
            : "GetUsage devolvió una respuesta inesperada",
        );
      }
      if (action === "cameras" || action === "all") {
        const all = await cameras("/Interface/Cameras/GetCameras");
        const shown = filter ? all.filter((c) => [c.Name, c.Description, c.ConnectionAddress].some((v) => has(v, filter))) : all.slice(0, 5);
        out.push("", `Cámaras: ${all.length}, activas ${all.filter((c) => c.Active).length}${filter ? `, coinciden ${shown.length}` : ""}`);
        for (const c of shown) out.push(`  ${c.Name} (${c.ConnectionAddress ?? "?"}:${c.ConnectionPort ?? "?"}) ${c.Active ? "activa" : "inactiva"}`);
        if (!filter && all.length > shown.length) out.push(`  ... y ${all.length - shown.length} más (usá filter)`);
      }
      if (action === "cameras-status" || action === "all") {
        const all = await cameras("/Interface/Cameras/GetStatus");
        const failing = all.filter((c) => c.Active && !c.Working);
        const shown = filter ? all.filter((c) => has(c.Name, filter)) : failing.slice(0, 40);
        out.push("", `Estado: ${all.length} cámaras, ${failing.length} activas con falla`);
        for (const c of shown) {
          const extra = [c.ActiveTime && `activa hace ${time(c.ActiveTime)}`, c.RecordingHours && `graba ${c.RecordingHours}h`, c.UsedDiskSpace && `disco ${bytes(c.UsedDiskSpace)}`];
          out.push(`  ${c.Name} [${c.Working ? "ok" : c.Active ? "FALLA" : "inactiva"}] ${extra.filter(Boolean).join(" | ")}`);
        }
      }
      return out.join("\n");
    } catch (e: any) {
      const why = e?.name === "TimeoutError" ? "timeout de 30s" : String(e?.message ?? e);
      return [...out, `ERROR consultando ${host}:${port}: ${why}`].join("\n");
    }
  },
};
