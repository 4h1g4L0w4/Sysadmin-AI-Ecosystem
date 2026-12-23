---
name: host-memory
description: Cómo leer y escribir la memoria de servidores (perfiles, observaciones, riesgos, relaciones, cambios e incidentes). Cargala antes de guardar hallazgos de un diagnóstico, al registrar un cambio o incidente, o si una tool memory-* devuelve un error.
---

# Memoria de servidores

Está en `memoria/`, en formato TOON. **Escribila solo con las tools `memory-*`**: a mano es fácil dejar un archivo que después no se puede leer.

## Antes de diagnosticar

`memory-read-context host=<host>` acepta el nombre, el hostname o la IP. Trae estado, servicios, puertos, facts, riesgos abiertos, relaciones y qué está vencido. Si no hay perfil, buscá `memoria/hosts/<host>.md` (formato viejo, solo lectura).

No des por vigente un fact vencido: refrescalo si importa para el pedido.

## Después de diagnosticar

Un solo `memory-write` por servidor, con todo lo del turno. Ya informa los conflictos: no hace falta llamar a `memory-conflicts`.

Obligatorios: `key`, `value`, `source` (la tool que lo obtuvo). El resto se completa solo; pasá `ttl_days` únicamente si el valor por defecto no sirve.

| Key | Va a | Ejemplo de value |
|---|---|---|
| `service.<nombre>` | servicios | `active`, `failed` (con `port` opcional) |
| `port.tcp.<n>` / `port.udp.<n>` | puertos | `LISTEN`, `closed` |
| `risk.<id>` | riesgos | descripción, con `severity` y `status` |
| cualquier otra | facts | `os.name`, `disk.root.used_percent` |

Usá siempre la misma key para el mismo dato: así se actualiza en vez de duplicarse.

**Riesgos:** `severity` es `critical`, `warning` o `info`; `status` es `open`, `mitigated` o `resolved`. Para cerrar uno, escribí la misma key con `status: resolved`.

## TTL por defecto

| Dato | Días |
|---|---|
| Uso de disco, memoria, carga | 1 |
| Hardware | 90 |
| SO, SSH, versiones | 30 |
| Lo demás | 7 |

## Cambios, incidentes y relaciones

- Cambio aplicado con autorización: `memory-log-change`.
- Incidente, resuelto o no: `memory-log-incident`.
- Relaciones: `memory-relation action=add from=web1 relation=proxea-a to=api1`. Al menos uno de los dos hosts debe tener perfil.

## Si algo falla

- **"no es TOON válido"**: la tool no tocó el archivo. Corré `memory action=migrate` (simula), mostrale el resultado al usuario y usá `apply=true` solo si lo aprueba.
- Un error de memoria no frena el diagnóstico: seguí y avisalo en el resumen.

## Reglas

- Nunca passwords, tokens ni claves. Las tools enmascaran los formatos conocidos, pero no son infalibles.
- `memory-compact` con `prune=true` borra facts viejos: solo a pedido del usuario.
