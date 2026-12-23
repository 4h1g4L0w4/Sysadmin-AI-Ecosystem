---
name: proxy-debug
description: Cómo encontrar la causa de errores 502, 503, 504 o sitios caídos detrás de nginx, Apache, Caddy, Traefik o HAProxy. Cargala cuando un sitio no responde, un proxy no levanta o hay que interpretar sus logs.
---

# Reverse proxies

Tool: `proxy-debug`. Modos: `auto` (default), `config`, `logs`, `full`. Con `proxy=nginx` va directo a uno.

## Método

1. ¿El proxy está activo y la config es válida?
2. ¿Qué upstream usa el sitio afectado?
3. ¿Ese upstream responde desde el servidor del proxy? `network-debug` con `target` y `targetPort`.
4. Si el upstream es un contenedor, `docker-debug`; si es un pod, `k8s-debug`.

Un 502 casi nunca es culpa del proxy: seguí hasta el backend antes de concluir.

## Errores comunes

| Log | Causa probable |
|---|---|
| `connect() failed (111: Connection refused)` | El backend no escucha en ese puerto |
| `no live upstreams` | Todos los backends están marcados como caídos |
| `upstream timed out (110)` | Backend lento: buscá por qué antes de subir el timeout |
| `upstream sent too big header` | `proxy_buffer_size` chico, típico con cookies grandes |
| `client intended to send too large body` | `client_max_body_size` |
| `(13: Permission denied)` al conectar | SELinux (`httpd_can_network_connect`) o permisos del socket |
| `SSL_do_handshake() failed` | TLS con el upstream: SNI, versión o certificado |

## Al leer la salida

- **Config "no verificable"**: el usuario SSH no puede leer algún archivo. No quiere decir que esté mal.
- **Proxy en contenedor**: la tool lo lista, pero no lee su config. Seguí con `docker-debug container=<nombre>`.
- El resumen 4xx/5xx solo cuenta las últimas líneas del log en formato common o combined.

## Qué guardar

`service.<proxy>`, `proxy.version`, `proxy.config_valid` y `risk.<id>` si quedó un problema abierto.
