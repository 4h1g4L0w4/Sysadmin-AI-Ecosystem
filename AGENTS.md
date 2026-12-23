# Sysadmin AI — Reglas del proyecto

## Ecosistema (lazy)

No ejecutes `opencode-sync` ni `self-check` al iniciar cada chat.

- **`self-check`**: solo si falla una tool del ecosistema, el output no tiene sentido, o el usuario lo pide.
- **`opencode-sync`**: solo si el usuario pide actualizar el repo (`pull=true` pide confirmación).
- Las tools las registra `.opencode/plugins/sysadmin.ts` y su código está en `.opencode/lib/tools/`. Tras cambiarlas: `opencode service restart`.
- Si self-check reporta fallos, presentalos antes de diagnosticar hosts remotos.
- **Nunca** pongas helpers en `.opencode/plugins/` (todo archivo ahí se carga como plugin): van en `.opencode/lib/`. OpenCode 2 no carga `.opencode/tools/`.

## Read-only (seguridad)

Las tools de diagnóstico **no modifican** el servidor remoto.

Preferí siempre una tool antes que `ssh` manual: el `ssh` manual pide confirmación cada vez. Usalo solo para lo que ninguna tool cubre.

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

**Composición:** un síntoma concreto → una tool. Varios síntomas → varias tools. Pedido "completo" → `memory-read-context` + `debug` + `recon` + `patch-status`.

Prioridad solo para **ordenar el resumen** (no para descartar): security → patch → proxy → ssl → digifort → k8s → docker → network → debug → recon.

Catch-all: sin host → preguntá; con host y sin match → `debug`.

## Flujo por pedido

1. **Sin host** → preguntá cuál es el servidor.
2. **Host nuevo** → `recon` primero. Preguntá relaciones solo si `entities/hosts/<host>.toon` no tiene ninguna.
3. **Host conocido** → `memory-read-context host=<host>`. Fallback legacy: `memoria/hosts/<host>.md`.
4. Si hay facts vencidos (`memory-stale`): refrescá solo lo relevante al pedido (o todo si piden diagnóstico completo).
5. Corré la/s tool/s de diagnóstico.
6. **Batch write:** acumulá observaciones y hacé **un** `memory-write` al final del host. Nunca passwords/tokens/secretos.
7. Si `memory-write` informa conflictos, incluilos en el resumen.
8. Cambio aplicado (autorizado) → `memory-log-change`.
9. Problema diagnosticado/resuelto → `memory-log-incident`.
10. Resumen: corto en prosa si fue puntual; estructurado si multi-tool o con hallazgos:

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

Escribí la memoria solo con estas tools, nunca editando los `.toon` a mano:

| Acción | Tool |
|---|---|
| Leer contexto | `memory-read-context` |
| Escribir observations | `memory-write` |
| Facts vencidos | `memory-stale` |
| Conflictos | `memory-conflicts` |
| Reconstruir perfil (mantenimiento) | `memory-compact host=<host>` |
| Relaciones | `memory-relation` |
| Log change | `memory-log-change` |
| Log incident | `memory-log-incident` |
| Crear directorios / reparar archivos | `memory` action=`init` \| `migrate` (simula; `apply=true` solo con OK del usuario) |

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
- Skills: `host-memory`, `security-audit`, `patch-status`, `proxy-debug`, `windows-admin`
- Commands: `/diagnose`, `/recon`, `/audit`, `/memory`

## AWS y Terraform

Antes de cualquier tarea de AWS o Terraform leé `terraform/eks/AGENTS.md` si existe (es local, no está en el repo): incluye las reglas de uso de AWS. Regla que vale siempre: nunca ejecutes `secretsmanager get-secret-value` ni `batch-get-secret-value`.
