---
description: Mapear un host nuevo (recon + memoria + relaciones)
agent: build
---

Explorá el host **$ARGUMENTS** como servidor (posiblemente) nuevo:

1. Si no hay host, preguntá.
2. Ejecutá `recon host=$ARGUMENTS`.
3. `memory-write` con observations del mapeo (batch único).
4. Si el perfil no tiene relaciones, preguntá al usuario si este host se conecta/proxea/depende de otros; registrá con `memory-relation` si confirma.
5. Recomendá (no ejecutes solo) `security-audit` si es host nuevo de producción.
6. Resumen estructurado del inventario encontrado.
