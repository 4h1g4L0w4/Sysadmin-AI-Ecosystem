# Sysadmin AI — Reglas del proyecto

## Ecosistema (lazy)

No ejecutes `opencode-sync` ni `self-check` al iniciar cada chat.

- **`self-check`**: solo si falla una tool del ecosistema, el output no tiene sentido, o el usuario lo pide.
- **`opencode-sync`**: solo tras `git pull` o si self-check reporta layout roto. Las tools cargan solas desde `.opencode/tools/` (no van en `plugin[]`).
- Si self-check reporta fallos, presentalos antes de diagnosticar hosts remotos.
- **Nunca** pongas helpers `_*.ts` en `.opencode/tools/` — van en `.opencode/lib/`.

## Read-only (seguridad)

Las tools de diagnóstico **no modifican** el servidor remoto.

Si hace falta una acción correctiva:
1. Informala como "Acción recomendada".
2. **No la ejecutes** sin confirmación explícita del usuario en ese turno.
3. Si autoriza: ejecutala y registrala con `memory-log-change`.

## Selección de tools

El usuario **nunca** debe nombrar la tool. Inferí por intención (descriptions de tools + skills).

| Intención | Tool |
|---|---|
| estado / lento / caído / errores generales | `debug` |
| servidor nuevo / qué hay / mapear | `recon` |
| Docker / contenedores | `docker-debug` |
| Kubernetes / pods / cluster | `k8s-debug` |
| red / DNS / ping / firewall / no llega | `network-debug` |
| SSL / certificado / TLS / HTTPS | `ssl-check` |
| Digifort / NVR / cámaras | `digifort` |
| seguridad / Lynis / hardening / CVE | `security-audit` |
| updates / parches / paquetes | `patch-status` |
| nginx/apache/caddy / 502 / 504 / reverse proxy | `proxy-debug` |
| relación entre hosts | `memory-relation` |

**Composición:** un síntoma concreto → una tool. Varios síntomas → varias tools. Pedido "completo" → `memory-read-context` + `debug` + `recon` + `patch-status` (quick).

Prioridad solo para **ordenar el resumen** (no para descartar): security → patch → proxy → ssl → digifort → k8s → docker → network → debug → recon.

Catch-all: sin host → preguntá; con host y sin match → `debug`.

## Flujo por pedido

1. **Sin host** → preguntá cuál es el servidor.
2. **Host nuevo** → `recon` primero. Preguntá relaciones solo si `entities/hosts/<host>.toon` no tiene ninguna.
3. **Host conocido** → `memory-read-context host=<host>`. Fallback legacy: `memoria/hosts/<host>.md`.
4. Si hay facts vencidos (`memory-stale`): refrescá solo lo relevante al pedido (o todo si piden diagnóstico completo).
5. Corré la/s tool/s de diagnóstico.
6. **Batch write:** acumulá observaciones y hacé **un** `memory-write` al final del host. Nunca passwords/tokens/secretos.
7. Después del write → `memory-conflicts host=<host>`.
8. Si las observations son redundantes con el perfil → `memory-compact host=<host>`.
9. Cambio aplicado (autorizado) → `memory-log-change`.
10. Problema diagnosticado/resuelto → `memory-log-incident`.
11. Resumen: corto en prosa si fue puntual; estructurado si multi-tool o con hallazgos:

```
── Resumen: <host> ──
Estado: <ok / warning / critical>
Servicios relevantes: <lista>
Riesgos activos: <lista>
Facts refrescados: <lista>
Conflictos detectados: <lista>
Acciones recomendadas: <lista>
```

## Memoria (API canónica)

Usá las tools especializadas (no el router `memory` salvo `init`):

| Acción | Tool |
|---|---|
| Leer contexto | `memory-read-context` |
| Escribir observations | `memory-write` |
| Facts vencidos | `memory-stale` |
| Conflictos | `memory-conflicts` |
| Compactar | `memory-compact` |
| Relaciones | `memory-relation` |
| Log change | `memory-log-change` |
| Log incident | `memory-log-incident` |
| Init layout | `memory` action=`init` |

Detalle de schemas, TTL y formato de observations: skill **`host-memory`**.

## SSH

Si una tool falla con `SSH_ERROR` / timeout / auth:
1. Informá el error específico.
2. Preguntá: otro puerto, otro usuario, o cancelar.
3. No reintentes sin confirmación.

Credenciales Digifort: `.env` (`DIGIFORT_USER` / `DIGIFORT_PASS`). No pasar password en el chat.

## Recursos

- `ssh-keys/` — claves (auto-detectadas)
- `memoria/entities|events|views|schemas/` — TOON canónico
- `memoria/hosts|incidentes/` — legacy MD (solo lectura fallback)
- Skills: `host-memory`, `security-audit`, `patch-status`, `proxy-debug`
- Commands: `/diagnose`, `/recon`, `/audit`, `/memory`
