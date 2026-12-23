---
name: security-audit
description: Cómo correr Lynis e interpretar y priorizar sus hallazgos. Cargala cuando pidan auditoría de seguridad, hardening, CIS o Lynis, o para evaluar la exposición de un servidor.
---

# Auditoría con Lynis

Tool: `security-audit`. Modos: `quick` (default, top 10) y `full` (todos los hallazgos). Puede tardar varios minutos.

## Si Lynis no está instalado

La tool lo informa y no descarga nada. Preguntale al usuario y, si acepta, repetí con `allowDownload=true`: OpenCode le va a pedir confirmación. Se baja una versión fija, se verifica su checksum, corre en un directorio temporal y se borra al terminar.

Al mapear un servidor nuevo, recomendá la auditoría, pero no la corras sin que la pidan.

## Interpretación

- **Sin root, Lynis saltea controles** y el índice no es comparable con uno corrido como root. Aclaralo.
- El índice sirve para comparar el mismo servidor en el tiempo. No es una nota de aprobado.
- **Priorizá por exposición, no por orden de la lista:** servicios abiertos a Internet, acceso SSH, paquetes vulnerables y, recién después, ajustes de kernel o banners.
- No recomiendes aplicar todas las sugerencias: varias rompen cosas (umask, módulos de kernel, reenvío de red en hosts con Docker).

Completá con `patch-status` para los paquetes y `debug` para los puertos en escucha.

## Qué guardar

`security.hardening_index`, `security.warnings_count` y un `risk.<id>` por cada hallazgo que necesite acción.
