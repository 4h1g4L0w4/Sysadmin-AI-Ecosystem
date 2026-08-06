---
description: Ver memoria TOON de un host (contexto, stale, conflictos)
agent: build
---

Mostrá el estado de memoria del host **$ARGUMENTS**:

1. Si no hay host, preguntá.
2. `memory-read-context host=$ARGUMENTS`.
3. `memory-stale host=$ARGUMENTS`.
4. `memory-conflicts host=$ARGUMENTS`.
5. `memory-relation action=list host=$ARGUMENTS`.
6. Resumí health, roles, risks, stale facts y relaciones. No corras diagnóstico remoto salvo que el usuario lo pida.