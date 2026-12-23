---
name: windows-admin
description: Diagnóstico de solo lectura en servidores Windows por OpenSSH y PowerShell, y problemas de conexión WinRM. Cargala cuando el servidor sea Windows o mencionen PowerShell remoto, WinRM, 5985/5986, IIS, servicios o eventos de Windows.
---

# Servidores Windows

Las tools `debug`, `recon` y similares son para Linux y no funcionan en Windows. Acá se usa `ssh` manual, que **pide confirmación en cada comando**: agrupá las consultas en pocas llamadas.

## Conexión

1. **OpenSSH con clave** (preferido): `ssh usuario@host 'powershell -NoProfile -Command "..."'`.
2. **WinRM**, si no hay SSH: con `network-debug` comprobá los puertos 5985 (HTTP) y 5986 (HTTPS). La sesión la abre el usuario en su terminal con `Enter-PSSession` y pega la salida.

No pidas passwords ni los pongas en un comando: quedan en el historial, en la lista de procesos y en el chat. Si solo hay acceso con password, el comando lo corre el usuario.

## Consultas de solo lectura

```powershell
# Sistema y último arranque
Get-CimInstance Win32_OperatingSystem | Select-Object Caption, Version, LastBootUpTime, FreePhysicalMemory
# Disco
Get-Volume | Where-Object DriveLetter | Select-Object DriveLetter, FileSystemLabel, SizeRemaining, Size
# Servicios automáticos detenidos
Get-CimInstance Win32_Service -Filter "StartMode='Auto' AND State<>'Running'" | Select-Object Name, State, ExitCode
# Procesos por memoria
Get-Process | Sort-Object WorkingSet64 -Descending | Select-Object -First 10 Name, Id, WorkingSet64
# Puertos en escucha
Get-NetTCPConnection -State Listen | Select-Object LocalAddress, LocalPort, OwningProcess
# Errores de las últimas 24 h
Get-WinEvent -FilterHashtable @{LogName='System','Application'; Level=1,2; StartTime=(Get-Date).AddDays(-1)} -MaxEvents 40 | Select-Object TimeCreated, ProviderName, Id, Message
# Parches instalados
Get-HotFix | Sort-Object InstalledOn -Descending | Select-Object -First 10
# IIS
Import-Module WebAdministration; Get-Website | Select-Object Name, State, PhysicalPath
```

Los servicios automáticos con inicio desencadenado (trigger start) pueden figurar detenidos sin que haya un problema.

## WinRM: errores comunes

| Síntoma | Qué revisar |
|---|---|
| Conexión rechazada | Servicio `WinRM`, listener (`winrm enumerate winrm/config/listener`), firewall |
| Acceso denegado | Que el usuario esté en `Remote Management Users` o sea administrador |
| Error de TLS en 5986 | Certificado del listener y nombre del host |
| Kerberos: SPN o reloj | Conectar por FQDN, no por IP; hora sincronizada con el DC |

## Reglas

Nada de `Restart-*`, `Stop-*`, `Set-*`, `Remove-*` ni `Install-*` sin confirmación en ese turno. Si se autoriza, registralo con `memory-log-change`.

## Qué guardar

`os.type=windows`, `os.name`, `service.<nombre>`, `port.tcp.<n>` y `risk.<id>`.
