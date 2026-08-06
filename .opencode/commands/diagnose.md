---
description: Diagnóstico de un host (contexto + debug + memoria)
agent: build
---

Diagnosticá el host **$ARGUMENTS** siguiendo el flujo del proyecto:

1. Si no hay argumento de host, preguntá cuál es.
2. `memory-read-context host=$ARGUMENTS` (fallback legacy MD si no hay TOON).
3. Si hay facts vencidos relevantes, refrescá solo esos.
4. Ejecutá `debug` (y otras tools si el contexto o el usuario indiquen síntomas concretos).
5. Un solo `memory-write` al final con observations relevantes.
6. `memory-conflicts host=$ARGUMENTS`.
7. Presentá resumen (corto o estructurado según hallazgos).
8. No apliques fixes sin confirmación explícita.
