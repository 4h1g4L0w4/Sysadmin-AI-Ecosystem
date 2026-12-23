<p align="center">
  <img src="https://img.shields.io/badge/opencode-Sysadmin%20AI%20Ecosystem-7C3AED?style=for-the-badge&logo=openai&logoColor=white" alt="Badge">
</p>

<h1 align="center">🛠️ Sysadmin AI Ecosystem</h1>

<p align="center">
  <b>Un ecosistema de herramientas inteligentes para administración de servidores · <a href="https://opencode.ai">OpenCode</a></b>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/License-MIT-blue?style=flat-square">
  <img src="https://img.shields.io/badge/Tools-21-7C3AED?style=flat-square">
  <img src="https://img.shields.io/badge/Skills-4-22C55E?style=flat-square">
  <img src="https://img.shields.io/badge/Commands-4-0EA5E9?style=flat-square">
  <img src="https://img.shields.io/badge/Powered%20by-OpenCode-FF6B35?style=flat-square">
</p>

---

## 📋 Tabla de Contenidos

- [Descripción General](#-descripción-general)
- [Instalación](#-instalación)
  - [Una línea](#una-línea-linuxmacos)
  - [Manual](#manual)
  - [Requisitos](#requisitos)
- [Arquitectura](#-arquitectura)
- [Tools Disponibles](#-tools-disponibles)
  - [debug](#debug)
  - [recon](#recon)
  - [docker-debug](#docker-debug)
  - [k8s-debug](#k8s-debug)
  - [network-debug](#network-debug)
  - [ssl-check](#ssl-check)
  - [proxy-debug](#proxy-debug)
  - [patch-status](#patch-status)
  - [security-audit](#security-audit)
  - [digifort](#digifort)
  - [memory-read-context](#memory-read-context)
  - [memory-write](#memory-write)
  - [memory-stale](#memory-stale)
  - [memory-conflicts](#memory-conflicts)
  - [memory-compact](#memory-compact)
  - [memory-relation](#memory-relation)
  - [memory-log-change](#memory-log-change)
  - [memory-log-incident](#memory-log-incident)
  - [memory](#memory)
  - [self-check](#self-check)
  - [opencode-sync](#opencode-sync)
- [Memoria Persistente (TOON)](#-memoria-persistente-toon)
- [Migración desde Markdown](#-migración-desde-markdown)
- [Permisos](#-permisos)
- [Tests](#-tests)
- [Flujo de Trabajo](#-flujo-de-trabajo)
- [Ejemplos de Uso](#-ejemplos-de-uso)
- [Skills](#-skills)
- [Roadmap](#-roadmap)
- [Contribuir](#-contribuir)
- [Licencia](#-licencia)

---

## 🚀 Descripción General

**Sysadmin AI Ecosystem** es un conjunto de herramientas (tools + skills) para [OpenCode](https://opencode.ai) que convierte a un asistente de IA en un **ingeniero de sistemas autónomo** capaz de:

- 🔍 Diagnosticar servidores remotos vía SSH
- 🐳 Inspeccionar contenedores Docker y orquestación Kubernetes
- 🌐 Analizar problemas de conectividad y red
- 🔐 Verificar certificados SSL/TLS
- 📹 Consultar servidores Digifort (NVR) — uso, cámaras, estado de grabación
- 🛡️ Auditar seguridad con Lynis — hardening index, warnings, suggestions
- 📦 Estado de parches y actualizaciones — paquetes pendientes, seguridad, compatibilidad
- 🌐 Diagnóstico de reverse proxies — nginx/apache/caddy/traefik/haproxy, config, logs de error, 5xx/4xx
- 🧠 **Memoria persistente TOON** con auto-roles, relaciones entre entidades, detección de conflictos, compactación inteligente y evidencia truncada
- ⚡ **Comportamiento autónomo del agente**: batch write de memoria, detección de contradicciones, refresco de facts vencidos, log de changes/incidents, permissions OpenCode y resumen estructurado post-diagnóstico. Self-check y opencode-sync solo bajo demanda (no en cada chat)

Todo **read-only** y **sin sudo** — seguro para entornos de producción. Ninguna tool modifica estado del servidor sin confirmación explícita del usuario. Las acciones correctivas se registran como cambios TOON (`memoria/events/changes/`).

---

## ⚡ Instalación

### Una línea (Linux/macOS)

```bash
curl -fsSL https://raw.githubusercontent.com/4h1g4L0w4/Sysadmin-AI-Ecosystem/main/install.sh | bash
```

O con wget:

```bash
wget -qO- https://raw.githubusercontent.com/4h1g4L0w4/Sysadmin-AI-Ecosystem/main/install.sh | bash
```

### Una línea (Windows PowerShell)

```powershell
powershell -ExecutionPolicy RemoteSigned -Command "iwr -useb https://raw.githubusercontent.com/4h1g4L0w4/Sysadmin-AI-Ecosystem/main/install.ps1 | iex"
```

### Manual

| Paso | Comando |
|------|---------|
| Clonar | `git clone https://github.com/4h1g4L0w4/Sysadmin-AI-Ecosystem.git && cd Sysadmin-AI-Ecosystem` |
| Claves SSH | `cp ~/.ssh/id_ed25519 ssh-keys/` |
| Credenciales | `cp .env.example .env` (opcional, solo Digifort) |
| Iniciar | `opencode` |

### Requisitos

- [Git](https://git-scm.com)
- [OpenCode](https://opencode.ai/docs/) **2.x** (con la versión 1 las tools no cargan)
- Docker o Node.js, solo para correr los tests
- **SSH agent** cargado con la clave (si tiene passphrase):
  ```bash
  eval $(ssh-agent) && ssh-add ~/.ssh/id_ed25519
  ```
- Autenticación SSH: **solo clave** (`BatchMode=yes`). No hay fallback por password.

---

## 🏗️ Arquitectura

```
sysadmin-ai-ecosystem/
├── AGENTS.md                      ← Reglas de comportamiento del agente
├── .env.example                   ← Template de credenciales (Digifort)
├── install.sh                     ← Instalador Linux/macOS
├── install.ps1                    ← Instalador Windows
├── ssh-keys/                      ← Claves SSH (auto-detectadas)
│   ├── id_ed25519
│   └── id_ed25519.pub
├── memoria/                       ← Memoria persistente (TOON)
│   ├── entities/hosts/            ← Estado consolidado hosts
│   ├── entities/services/         ← Estado consolidado servicios
│   ├── entities/clusters/         ← Estado consolidado clusters
│   ├── events/observations/       ← Observaciones históricas
│   ├── events/incidents/          ← Incidentes
│   ├── events/changes/            ← Cambios aplicados
│   ├── events/audit/ssh.log       ← Audit log SSH
│   ├── views/host-context/        ← Vista compacta para IA
│   ├── schemas/                   ← Contratos TOON
│   ├── hosts/                     ← [legacy] Markdown
│   └── incidentes/                ← [legacy] Markdown
└── .opencode/
    ├── package.json
    ├── commands/                  ← /diagnose /recon /audit /memory
    ├── plugins/sysadmin.ts        ← Registra las tools en OpenCode 2 y aplica permisos
    ├── lib/
    │   ├── tools/                 ← Código de cada tool
    │   ├── _*.ts                  ← SSH, memoria, redacción de secretos, permisos
    │   └── vendor/                ← TOON 4.4.0 (MIT), sin dependencias npm
    ├── tests/
    └── skills/
        ├── host-memory/
        ├── security-audit/
        ├── patch-status/
        ├── proxy-debug/
        └── windows-admin/
```

> OpenCode 2 no carga `.opencode/tools/`. Todo archivo en `.opencode/plugins/` se carga como plugin: los helpers van en `.opencode/lib/`.
> Tras modificar una tool: `opencode service restart`.
> Relaciones entre hosts viven en el **host profile** (`relations[]`).

### ⚙️ Cómo funciona

```
Usuario → "chequeá el servidor 192.168.1.50 que está lento"
         │
         ▼
    [AGENTS.md] → deduce: usa debug
         │
         ▼
    [memory-read-context host=192.168.1.50] → contexto TOON
         │
         ▼
    [debug] → SSH read-only
         │
         ▼
    [memory-write] → batch observations → TOON + conflictos
         │
         ▼
    Resumen
```

---

## 🧰 Tools Disponibles

Las tools de diagnóstico remoto se conectan por SSH, ejecutan solo comandos de lectura y ocultan los secretos conocidos de la salida. Si la conexión falla devuelven `SSH_ERROR` y ningún dato.

Todas ellas aceptan además `host` (requerido), `port`, `username`, `identityFile` y `proxyJump`. La clave se toma de `ssh-keys/<host>`, de la única clave que haya en `ssh-keys/`, o de tu `~/.ssh/config`.

### debug

Estado general de un servidor Linux por SSH, solo lectura: carga, memoria, disco, inodos, procesos, puertos, servicios fallidos y errores del journal. Usala ante 'está lento', 'está caído', 'tira errores' o cuando no haya una tool más específica. Con service agrega estado y logs de ese servicio.

| Parámetro | Descripción |
|---|---|
| `service` | Unidad systemd a inspeccionar, ej. 'nginx' o 'postgresql@14-main' |

### recon

Inventario de un servidor Linux por SSH, solo lectura: SO, servicios, puertos, contenedores, pods, runtimes, configs de proxy y directorios de aplicaciones. Usala con un servidor nuevo o ante '¿qué hay en este host?'. Para diagnosticar una falla usá debug.

### docker-debug

Diagnóstico de Docker en un servidor por SSH, solo lectura: contenedores, consumo, imágenes, redes, volúmenes y espacio. Con container agrega estado, límites, montajes, healthcheck y logs. De las variables de entorno muestra solo los nombres.

| Parámetro | Descripción |
|---|---|
| `container` | Nombre o ID del contenedor a inspeccionar |

### k8s-debug

Diagnóstico de Kubernetes por SSH a un host con kubectl, solo lectura: nodos, pods, workloads, services, ingress, eventos y consumo. Con pod (y namespace) agrega describe, logs actuales y logs del contenedor anterior, útil ante CrashLoopBackOff, ImagePullBackOff o pods Pending.

| Parámetro | Descripción |
|---|---|
| `namespace` | Namespace. Omitir para ver todos |
| `pod` | Pod a inspeccionar. Requiere namespace |

### network-debug

Prueba la conectividad DESDE un servidor (host) HACIA un destino (target) por SSH, solo lectura: DNS, ping, ruta, HTTP y puertos TCP. Usala ante 'no llega', 'no resuelve' o sospecha de firewall. Para certificados usá ssl-check.

| Parámetro | Descripción |
|---|---|
| `target` (requerido) | Hostname o IP de destino |
| `targetPort` | Puerto TCP de destino a probar |
| `test` | Prueba a correr (default: all) — `all`, `ping`, `dns`, `traceroute`, `mtr`, `http`, `ports` |

### ssl-check

Revisa el certificado TLS de un destino (target) conectándose desde un servidor (host) por SSH, solo lectura: vencimiento y días restantes, emisor, SANs, cadena, verificación y versiones TLS aceptadas. Usala ante errores de certificado o HTTPS.

| Parámetro | Descripción |
|---|---|
| `target` (requerido) | Hostname a revisar, ej. 'example.com' |
| `targetPort` | Puerto TLS (default: 443) |
| `sni` | Nombre SNI (default: target) |

### proxy-debug

Diagnóstico de nginx, apache, caddy, traefik y haproxy en un servidor por SSH, solo lectura: test de config, vhosts y upstreams, errores recientes y resumen de 4xx/5xx. Usala ante 502, 504 o cuando un sitio detrás de un proxy no responde.

| Parámetro | Descripción |
|---|---|
| `mode` | auto: resumen (default), config, logs o full — `auto`, `config`, `logs`, `full` |
| `proxy` | Limita a un proxy. Omitir para detectar — `nginx`, `apache`, `caddy`, `traefik`, `haproxy` |
| `configPath` | Archivo o directorio de config no estándar. Requiere proxy |
| `errorLog` | Ruta del log de errores no estándar. Requiere proxy |
| `accessLog` | Ruta del access log no estándar. Requiere proxy |

### patch-status

Actualizaciones pendientes de un servidor por SSH, solo lectura (apt, dnf, yum): totales, de seguridad, paquetes que se eliminarían, retenidos y reinicio pendiente. Usa el índice ya descargado e informa su antigüedad. Usala ante 'parches', 'updates' o antes de un upgrade.

| Parámetro | Descripción |
|---|---|
| `mode` | summary (default), full: lista completa, security: solo seguridad — `summary`, `full`, `security` |

### security-audit

Auditoría de seguridad con Lynis por SSH: hardening index, warnings y sugerencias. Tarda varios minutos. No cambia la configuración del servidor; solo usa un directorio temporal que borra. Usala ante pedidos de auditoría, hardening o CIS.

| Parámetro | Descripción |
|---|---|
| `mode` | quick: top 10 (default). full: todos los hallazgos — `quick`, `full` |
| `allowDownload` | Permite descargar Lynis si no está instalado. Solo con autorización del usuario |

### digifort

Estado de un servidor Digifort (NVR) por su API HTTP, solo lectura: uso del servidor, cámaras y grabación. Usala ante cámaras caídas o que no graban. Las credenciales salen de .env; no las pidas en el chat.

| Parámetro | Descripción |
|---|---|
| `host` (requerido) | IP o hostname del servidor Digifort |
| `port` | Puerto HTTP (default: 8601) |
| `action` | Qué consultar (default: all) — `all`, `usage`, `cameras`, `cameras-status` |
| `filter` | Filtra cámaras por nombre, IP o descripción. Sin filtro lista las que fallan y un resumen |

### memory-read-context

Lee lo que ya se sabe de un servidor: salud, servicios, puertos, facts vigentes, riesgos, relaciones y datos vencidos. Usala antes de diagnosticar un host conocido.

| Parámetro | Descripción |
|---|---|
| `host` (requerido) | Hostname, IP o alias del servidor |

### memory-write

Guarda en memoria lo observado de un servidor. Llamala una sola vez al final, con todos los hallazgos del turno. Nunca incluyas contraseñas ni tokens.

| Parámetro | Descripción |
|---|---|
| `host` (requerido) | Hostname, IP o alias del servidor |
| `observations` (requerido) |  |

### memory-stale

Lista los datos vencidos de un servidor, con la fecha en que vencieron.

| Parámetro | Descripción |
|---|---|
| `host` (requerido) | Hostname, IP o alias del servidor |

### memory-conflicts

Detecta contradicciones en la memoria de un servidor: servicio activo con puerto cerrado, riesgos abiertos que ya se resolvieron o que vencieron sin revalidar.

| Parámetro | Descripción |
|---|---|
| `host` (requerido) | Hostname, IP o alias del servidor |

### memory-compact

Mantenimiento: reconstruye el perfil de un servidor con las observaciones de todas las semanas. Con prune elimina facts y riesgos resueltos con más de 90 días de vencidos; usalo solo si el usuario lo pide.

| Parámetro | Descripción |
|---|---|
| `host` (requerido) | Hostname, IP o alias del servidor |
| `prune` | Eliminar lo vencido hace más de 90 días (default: false) |

### memory-relation

Registra (add) o lista (list) relaciones entre servidores, clusters y servicios.

| Parámetro | Descripción |
|---|---|
| `action` (requerido) | add o list — `add`, `list` |
| `host` | Para list: servidor a consultar |
| `from` | Para add: origen. Host, o cluster:<nombre> / service:<nombre> |
| `relation` | Para add: tipo de relación — `proxea-a`, `depende-de`, `conecta-a`, `balancea-a`, `es-clon-de`, `member-of`, `hosts`, `runs-on` |
| `to` | Para add: destino, con el mismo formato que from |

### memory-log-change

Registra un cambio ya aplicado en un servidor con autorización del usuario (reinicio, edición de config, fix).

| Parámetro | Descripción |
|---|---|
| `host` (requerido) | Hostname, IP o alias del servidor |
| `summary` (requerido) | Qué cambió y por qué |
| `action` | Default: applied — `applied`, `rolledback`, `in-progress` |
| `evidence` | Salida que lo comprueba |
| `id` | Id propio. Omitir para generarlo |

### memory-log-incident

Registra un incidente diagnosticado en un servidor, esté resuelto o no.

| Parámetro | Descripción |
|---|---|
| `host` (requerido) | Hostname, IP o alias del servidor |
| `summary` (requerido) | Qué pasó y la causa |
| `severity` | Default: warning — `critical`, `high`, `warning`, `low`, `info` |
| `status` (requerido) | Estado actual del incidente — `open`, `mitigated`, `resolved` |
| `evidence` | Salida que lo respalda |
| `opened_at` | ISO 8601 (default: ahora) |
| `resolved_at` | ISO 8601 (default: ahora, si status es resolved) |
| `id` | Id propio. Omitir para generarlo |

### memory

Administración de la memoria: init crea los directorios; migrate repara archivos TOON escritos a mano. migrate solo simula salvo apply=true, que requiere que el usuario haya visto y aprobado la simulación.

| Parámetro | Descripción |
|---|---|
| `action` (requerido) | init o migrate — `init`, `migrate` |
| `apply` | Para migrate: escribir los cambios, con backup |

### self-check

Verifica el ecosistema local: permisos, skills, claves y que la memoria sea legible. Usala si falla una tool o si el usuario lo pide, no al iniciar cada chat.

### opencode-sync

Actualiza este repo con git pull --ff-only y verifica el resultado. Solo si el usuario lo pide.

| Parámetro | Descripción |
|---|---|
| `pull` | Hacer git pull (default: false, solo verifica) |
| `branch` | Rama (default: main) |

---

## 🧠 Memoria Persistente (TOON)

La memoria canónica usa **TOON** (Token-Oriented Object Notation), un formato compacto para LLMs. Reemplaza al Markdown legacy como fuente de verdad.

### Arquitectura

```
memoria/
├── entities/hosts/<host>.toon      ← estado consolidado del host
├── entities/services/<svc>.toon     ← estado consolidado de servicios
├── entities/clusters/<cls>.toon     ← estado consolidado de clusters
├── events/observations/<week>.toon  ← observaciones históricas (append)
├── events/incidents/<id>.toon       ← incidentes
├── events/changes/<id>.toon         ← cambios aplicados
├── events/audit/ssh.log             ← log de comandos SSH ejecutados
├── views/host-context/<host>.toon   ← vista compacta para IA (leer esto)
└── schemas/*.toon                   ← contratos TOON
```

**Principios:**
- **events/** = historial append-only — nunca se borra
- **entities/** = estado consolidado actual — se actualiza por merge (con tiebreaker por confianza/frescura), incluye relaciones entre entidades
- **views/** = contexto generado para consumo rápido de la IA (incluye relaciones visibles)
- **schemas/** = contratos TOON con descripción de tablas y campos

### Flujo de datos

```
Tool (debug/recon/etc.)
    │
    ▼
memory-write → events/observations/   (historial raw)
    │
    ▼
                 → entities/hosts/<host>.toon  (consolidación por merge)
    │
    ▼
                 → views/host-context/<host>.toon  (vista IA)
```

### Ejemplo: Host entity (TOON)

```toon
schema: sysadmin.host-profile.v1
entity: host:192.168.1.50
host: 192.168.1.50
hostname: web-prod-01
last_seen: 2026-06-12T14:22:00-03:00

roles[2]: reverse-proxy,app-host

services[2]{name,status,enabled,port,source,observed_at,confidence,ttl_days}:
  nginx,active,true,443,recon,2026-06-12T14:22:00-03:00,0.96,7
  docker,active,true,,debug,2026-06-12T14:22:00-03:00,0.94,14

facts[2]{key,value,source,observed_at,confidence,ttl_days}:
  os.name,Ubuntu,recon,2026-06-12T14:22:00-03:00,0.98,30
  disk.root.usage_percent,82,debug,2026-06-12T14:22:00-03:00,0.98,3

known_risks[1]{id,severity,summary,status,source,observed_at,confidence,ttl_days}:
  disk_root_high,warning,"root filesystem above 80%",open,debug,2026-06-12T14:22:00-03:00,0.90,3
```

### Ejemplo: Host context view (TOON — lo que lee la IA)

```toon
schema: sysadmin.host-context.v1
entity: host:192.168.1.50
generated_at: 2026-06-12T15:00:00-03:00

summary:
  health: warning
  role: reverse-proxy + app-host
  reason: root filesystem above 80%

current_services[2]{name,status,port,last_seen}:
  nginx,active,443,2026-06-12T14:22:00-03:00
  docker,active,,2026-06-12T14:22:00-03:00

open_risks[1]{id,severity,summary,last_seen}:
  disk_root_high,warning,"root filesystem above 80%",2026-06-12T14:22:00-03:00

recommended_next_tools[2]: debug,recon
```

### Legacy Markdown

Los archivos `memoria/hosts/*.md` y `memoria/incidentes/*.md` **no se borran**: quedan como respaldo de lectura para hosts sin perfil TOON.

### Reparar archivos escritos a mano

`memory action=migrate` muestra qué cambiaría sin escribir nada. Con `apply=true` pide confirmación, guarda los originales en `.backup/` y repara. Ninguna tool pisa un archivo que no puede leer.

## 🔐 Permisos

- Las tools de diagnóstico corren sin preguntar.
- Todo `ssh`, `scp` o `rsync` manual pide confirmación, aunque hayas elegido "permitir siempre". Lo mismo la edición manual de `memoria/entities` y `memoria/events`.
- También piden confirmación: descargar Lynis en un servidor, `git pull` y `migrate` con `apply=true`.
- `.env` y `ssh-keys/` están vedados para la tool de lectura. Un comando de shell que hayas autorizado sí puede leerlos.

Para el resto de los comandos rigen las reglas de `opencode.json` más tus aprobaciones guardadas, que conviene revisar cada tanto con `opencode api permission.saved.list`.

## 🧪 Tests

```bash
docker run --rm -v "$PWD/.opencode:/w" -w /w node:22 sh -c 'npm ci && npm run typecheck && npm test'
```

---

## 🔄 Flujo de Trabajo

```mermaid
graph TD
    A[Usuario pide ayuda] --> B{Host conocido?}
    B -->|No| C[recon]
    B -->|Sí| D[memory-read-context]
    C --> E[Tool/s según síntomas]
    D --> E
    E --> G[memory-write batch + conflictos]
    G --> I{Cambio autorizado?}
    I -->|Sí| J[memory-log-change]
    I -->|No| K[Resumen]
    J --> L[memory-log-incident si aplica]
    L --> K
```

Commands TUI: `/diagnose <host>`, `/recon <host>`, `/audit <host>`, `/memory <host>`.

## 💡 Ejemplos de Uso

| Qué decís | Qué hace la IA |
|-----------|---------------|
| *"chequeá el estado del servidor 10.0.0.5"* | `debug(host: "10.0.0.5")` → muestra recursos, puertos, logs |
| *"explorá el servidor nuevo 192.168.1.100"* | `recon(host: "192.168.1.100")` → mapea servicios y runtimes |
| *"el contenedor de redis no responde en el server db1"* | `docker-debug(host: "db1", container: "redis")` → logs, health, stats |
| *"no llego desde el server web1 a la API en api.internal:443"* | `network-debug(host: "web1", target: "api.internal", targetPort: 443)` |
| *"verificá el certificado de ejemplo.com desde el server proxy1"* | `ssl-check(host: "proxy1", target: "ejemplo.com")` |
| *"los pods en producción están reiniciando"* | `k8s-debug(host: "master1", namespace: "prod")` |
| *"cómo está el NVR 10.10.10.10"* | `digifort(host: "10.10.10.10")` → usage + cameras + status |
| *"mostrame solo la cámara de la entrada"* | `digifort(host: "10.10.10.10", action: "cameras", filter: "entrada")` |
| *"auditá la seguridad del server 10.0.0.5"* | `security-audit(host: "10.0.0.5")` → hardening index + warnings + suggestions |
| *"dame el reporte completo de lynis del server db1"* | `security-audit(host: "db1", mode: "full")` |
| *"qué updates hay pendientes en el server web1"* | `patch-status(host: "web1")` → resumen + security |
| *"mostrame solo los security updates del server app1"* | `patch-status(host: "app1", mode: "security")` |
| *"el proxy no responde, da 502"* | `proxy-debug(host: "proxy1")` → syntax check + errores + 5xx |
| *"revisá la config de apache en web1"* | `proxy-debug(host: "web1", mode: "config", proxy: "apache")` |
| *"guardá el estado actual del server 10.0.0.5"* | `memory-write host=10.0.0.5 observations=<JSON>` |
| *"qué sabe la memoria sobre db1"* | `memory-read-context host=db1` |
| *"inicializá la memoria"* | `memory action=init` |
| *"registrá que reinicié nginx en web1"* | `memory-log-change host=web1 summary=...` |
| *"vinculá web1 como proxy de api1"* | `memory-relation action=add from=web1 relation=proxea-a to=api1` |
| *"verificá la instalación"* | `self-check` |
| *"sincronizá / verificá tools después del pull"* | `opencode-sync` o `self-check` |

---

## 📦 Migración desde Markdown

La memoria canónica del proyecto migró de Markdown (`memoria/hosts/*.md`) a **TOON** (`memoria/entities/hosts/*.toon`).

**Qué cambió:**
- Memoria canónica → TOON (formato compacto para LLMs)
- La IA lee `views/host-context/*.toon` en lugar de `hosts/*.md`
- Las observaciones se guardan con `memory-write`
- El historial queda en `events/observations/` (append-only)

**Qué NO cambió:**
- Los archivos `memoria/hosts/*.md` NO se borran
- La IA puede caer a Markdown si no hay contexto TOON
- Las tools existentes siguen funcionando sin cambios
- La falla de memoria no rompe el diagnóstico

Para pasar un host del formato viejo, pedile a la IA que lea su `.md` y guarde los datos con `memory-write`.

---

## 📜 Skills

| Skill | Descripción |
|-------|-------------|
| [host-memory](.opencode/skills/host-memory/SKILL.md) | Gestión de memoria TOON + fallback Markdown. Incluye lectura de contexto y escritura de observaciones |
| [security-audit](.opencode/skills/security-audit/SKILL.md) | Cuándo y cómo ejecutar auditorías Lynis, interpretar resultados, persistir hallazgos |
| [patch-status](.opencode/skills/patch-status/SKILL.md) | Evaluación de actualizaciones pendientes, compatibilidad y riesgos de upgrade |
| [proxy-debug](.opencode/skills/proxy-debug/SKILL.md) | Diagnóstico de reverse proxies, interpretación de errores comunes |
| [windows-admin](.opencode/skills/windows-admin/SKILL.md) | Diagnóstico de solo lectura en Windows por OpenSSH y PowerShell |

---


## 🗺️ Roadmap

- [x] **`digifort`** — consulta de servidores Digifort NVR (uso, cámaras, estado de grabación)
- [x] **`security-audit`** — auditoría de seguridad con Lynis
- [x] **`patch-status`** — estado de parches y actualizaciones
- [x] **`proxy-debug`** — diagnóstico de reverse proxies
- [x] **`memory`** — memoria persistente TOON con lectura/escritura/consolidación
- [x] **Merge tiebreaker** — consolidación inteligente por confianza/frescura
- [x] **Auto-roles** — derivación automática del rol del host según servicios
- [x] **Detección de redundancia** — compactación de observaciones duplicadas
- [x] **Relaciones entre entidades** — grafos dirigidos host → service → cluster
- [x] **Evidencia truncada** — límite de 5KB con redacción de secretos
- [x] **Semana ISO corregida** — agrupación correcta por semana ISO 8601
- [x] **Instaladores** — install.sh (Linux/macOS) + install.ps1 (Windows)
- [x] **AGENTS.md slim + bootstrap lazy** — sin sync/self-check en cada chat
- [x] **memory-log-change / memory-log-incident** — schemas v1 tipados
- [x] **Commands** — `/diagnose` `/recon` `/audit` `/memory`
- [x] **Permisos** — SSH manual siempre pregunta, `.env` y `ssh-keys/` protegidos
- [ ] **`db-query`** — consultas SQL read-only a PostgreSQL/MySQL
- [ ] **`ansible-run`** — ejecución de playbooks Ansible para remediación
- [ ] **`prometheus-mcp`** — integración con Prometheus para métricas
- [ ] **Soporte multi-key** — selección automática de la clave correcta por host
- [x] **Plugin de OpenCode 2** — reemplaza `.opencode/tools/`
- [ ] **observations_suggested** en tools de diagnóstico

---

## 🤝 Contribuir

1. Fork el proyecto
2. Creá tu rama (`git checkout -b feature/awesome-tool`)
3. Commit (`git commit -am 'feat: add awesome tool'`)
4. Push (`git push origin feature/awesome-tool`)
5. Abrí un Pull Request

---

## 📄 Licencia

MIT © 2026 — Construido con [OpenCode](https://opencode.ai)

---

<p align="center">
  Hecho con ❤️ para sysadmins que quieren delegar el troubleshooting a la IA
</p>
