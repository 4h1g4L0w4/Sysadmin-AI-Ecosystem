---
name: host-memory
description: Memoria TOON por host. Cargar antes de diagnosticar un servidor conocido. Cubre lectura de contexto, batch write de observations, TTL, conflictos, changes e incidents.
---

# Memoria de servidores (TOON)

> Rutas `./` relativas a la **raíz del proyecto**.
> Canónico = TOON. Legacy MD en `./memoria/hosts/` e `./memoria/incidentes/` solo fallback (no borrar).

## Layout

```
memoria/
├── entities/hosts/<host>.toon
├── entities/services|clusters/
├── events/observations/<week>.toon
├── events/incidents/<id>.toon
├── events/changes/<id>.toon
├── events/audit/ssh.log
├── views/host-context/<host>.toon   ← leer primero
└── schemas/*.toon
```

Relaciones entre hosts viven en el **host profile** (`relations[]`), no en un directorio aparte.

## Flujo

### ANTES de diagnosticar (host conocido)

1. `memory-read-context host=<host>`
2. Si vacío → fallback `./memoria/hosts/<host>.md`
3. Si hay stale → `memory-stale host=<host>` y refrescá solo facts relevantes al pedido

### DESPUÉS (batch — una sola escritura por host)

Acumulá hallazgos de **todas** las tools del turno y llamá **una vez**:

`memory-write host=<host> observations=<JSON array>`

Cada observation:

| Campo | Ejemplo |
|---|---|
| id | único, ej `obs-web1-disk-20260806` |
| entity | `host:web1` (se completa si falta) |
| key | `service.nginx`, `os.name`, `disk.usage_percent` |
| value | string \| number \| boolean |
| source | tool que lo generó (`debug`, `recon`, …) |
| observed_at | ISO 8601 |
| confidence | 0–1 |
| ttl_days | ver tabla TTL |
| evidence | opcional (se redacta y trunca) |

Efectos: append en `events/observations/`, merge en entity, regenerate view.

Luego: `memory-conflicts host=<host>`. Si redundante con el perfil → `memory-compact host=<host>`.

### Changes e incidents (tools dedicadas)

- Cambio aplicado (con OK del usuario) → `memory-log-change host=… summary=… action=applied|rolledback|in-progress`
- Incidente → `memory-log-incident host=… summary=… severity=… status=open|resolved|mitigated`

No uses `memory-write` con keys `incident.*` / `change.*` para esto.

## TTL de referencia

| Tipo | TTL | Ejemplos |
|---|---|---|
| Hardware fijo | 90+ d | CPU cores, RAM total |
| Config estable | 14–30 d | OS version, paquetes, proxy config |
| Estado servicios | 1–3 d | active/inactive, puertos |
| Métricas de uso | 0.25–1 d | disk %, mem %, load |
| Seguridad | 7 d | Lynis, CVEs |
| Relaciones | sin TTL | proxiesa, depende-de, … |

## Relaciones

`memory-relation action=add|list`  
Tipos: `proxiesa`, `depende-de`, `conecta-a`, `balancea-a`, `es-clon-de`

## Reglas

- Nunca passwords, tokens ni secretos en observations/evidence
- Si `memory-*` falla, seguí diagnosticando; no bloquees el flujo
- No confiar en facts vencidos sin refrescar
- API canónica = tools especializadas (`memory-read-context`, `memory-write`, …). Router `memory` solo para `init`
