---
name: patch-status
description: Cómo interpretar actualizaciones pendientes y evaluar el riesgo de un upgrade. Cargala cuando pregunten por updates, parches, paquetes atrasados, dist-upgrade o si es seguro actualizar un servidor.
---

# Parches y riesgo de upgrade

Tool: `patch-status`. Modos: `summary` (default), `security`, `full`.

## Antes de concluir

- **Antigüedad del índice.** La tool usa el índice que ya tiene el servidor, no lo actualiza. Con más de 7 días, los conteos pueden quedar cortos: decilo.
- **"los conteos pueden no ser reales"** significa que el gestor falló. No informes 0 updates.
- **Reinicio "no se pudo determinar"** no es lo mismo que "no".
- En CentOS 7 y otras versiones sin soporte, 0 updates de seguridad no significa que esté al día.

## Riesgo

| Señal | Riesgo |
|---|---|
| Se eliminarían paquetes | Alto: revisá cuáles antes de recomendar el upgrade |
| Updates de seguridad pendientes | Alto si el servicio está expuesto a Internet |
| Paquetes retenidos (held) | Medio: alguien los fijó, preguntá por qué |
| Paquetes huérfanos | Bajo o medio: ya no reciben parches |
| Reinicio pendiente | El kernel o las libs parcheadas todavía no están en uso |

## Al recomendar

Proponé, sin ejecutar: snapshot o backup, primero seguridad, ventana de mantenimiento si hay reinicio, y cómo volver atrás.

## Qué guardar

`patch.updates_total`, `patch.security_updates`, `patch.reboot_required`, y `risk.patches` si hay seguridad pendiente.
