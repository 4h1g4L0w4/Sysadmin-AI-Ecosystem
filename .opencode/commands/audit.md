---
description: Auditoría seguridad + parches de un host
agent: build
---

Auditá el host **$ARGUMENTS**:

1. Si no hay host, preguntá.
2. `memory-read-context host=$ARGUMENTS`.
3. En paralelo cuando se pueda: `security-audit` + `patch-status` (si Lynis no está instalado, preguntá antes de descargarlo).
4. Un `memory-write` al final con findings (hardening, updates, risks).
5. Resumen con riesgos priorizados y acciones recomendadas (sin aplicar cambios).
