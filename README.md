<div align="center">

<img src="screenshots/printstash-slice-logo-wide.jpg#gh-light-mode-only" alt="PrintStash Slice" width="620" />
<img src="screenshots/printstash-slice-logo-wide-dark.jpg#gh-dark-mode-only" alt="PrintStash Slice" width="620" />

### De la biblioteca de modelos al G-code, sin salir del navegador

**PrintStash Slice** es un fork de [PrintStash](https://github.com/xiao-villamor/PrintStash) que añade
**laminado directo con el motor de OrcaSlicer**, con las técnicas de post-proceso
**StepWeave** y **BrickLayers**, y deja el G-code resultante como una revisión más de tu modelo.

[![Licencia: Elastic-2.0](https://img.shields.io/badge/Licencia-Elastic--2.0-414b5b?style=flat&labelColor=252c36)](./LICENSE)
[![Docker en GHCR](https://img.shields.io/badge/Docker-GHCR-414b5b?style=flat&labelColor=252c36&logo=docker&logoColor=white)](https://github.com/RafaelReyesCarmona/PrintStash-Slice/pkgs/container/printstash-orca)
[![Fork de PrintStash](https://img.shields.io/badge/fork%20de-xiao--villamor%2FPrintStash-1fa89a?style=flat&labelColor=252c36)](https://github.com/xiao-villamor/PrintStash)

[**Instalar**](#elige-cómo-instalarlo) · [**Qué cambia**](#cambios-desde-la-versión-original) · [**Laminar con OrcaSlicer Web**](#laminar-con-orcaslicer-web) · [**Imprimir directamente**](#añadir-una-impresora-e-imprimir-directamente) · [**StepWeave y BrickLayers**](#stepweave-y-bricklayers) · [**Laminador externo**](#laminador-externo-y-personalización) · [**Web del proyecto**](https://rafaelreyescarmona.github.io/PrintStash-Slice/)

</div>

> [!NOTE]
> **Este repositorio es un fork de [PrintStash](https://github.com/xiao-villamor/PrintStash)**, creado por
> xiao-villamor y publicado bajo la Elastic License 2.0. Todo lo que no está descrito como novedad en este
> documento (biblioteca, revisiones, costes, impresoras…) es del proyecto original y
> se documenta en [printstash.org](https://www.printstash.org/es/). Este fork no está afiliado ni respaldado
> por el proyecto original. Consulta [Licencia y créditos](#licencia-y-créditos).

## Qué añade este fork

| | PrintStash (original) | **PrintStash Slice** |
| --- | --- | --- |
| Biblioteca, revisiones de G-code, costes, impresoras | ✅ | ✅ (sin cambios) |
| Laminar un modelo desde la propia aplicación | — | ✅ **OrcaSlicer Web** |
| Ajuste fino del perfil (calidad, relleno, velocidad, temperatura, soportes) antes de laminar | — | ✅ |
| Vista previa del G-code por capas, con tiempo y filamento estimados | ✅ (G-code ya existente) | ✅ también del recién laminado |
| Post-proceso **StepWeave + BrickLayers** integrado | — | ✅ |
| Perfiles de impresora, filamento y proceso (base de perfiles de SimplyPrint) y perfiles propios guardables | — | ✅ |
| Adjuntar el G-code laminado al modelo como revisión | manual | ✅ en un clic |
| Abrir el archivo en un laminador de escritorio y configurarlo | ✅ | ✅ con ruta de ejecutable personalizada |
| Instalar con Docker | ✅ | ✅ con el motor de laminado incluido |
| Instalar sin Docker en Linux o WSL2, a mano o con [Pinokio](https://pinokio.co/) | — | ✅ (prototipo) |
| Importar una copia de seguridad de una biblioteca guardada en otra ruta | — | ✅ pregunta y adapta las rutas |

### Cambios desde la versión original

Este fork parte del código de PrintStash del 12 de diciembre de 2026 (posterior a la versión 0.17.1, commit
[`fa88123`](https://github.com/xiao-villamor/PrintStash/commit/fa8812374a3fbe2b5b989c3a7d9355af324b1ee2)). Desde entonces ha cambiado esto:

**Laminado**

- [OrcaSlicer Web](#laminar-con-orcaslicer-web): panel de laminado en la ficha del modelo, con ajuste fino, vista previa
  por capas y adjuntar como revisión. Lo ejecuta un servicio nuevo, [`orca-worker`](./orca-worker).
- [StepWeave y BrickLayers](#stepweave-y-bricklayers) integrados, y [scripts de post-proceso propios](#3-añadir-tus-propios-scripts-de-post-proceso).
- [Perfiles](#perfiles) de SimplyPrint y perfiles propios de filamento y proceso.
- [Límites y limpieza automática](#espacio-ocupado-por-los-laminados) de los laminados que no se adjuntan.
- Los 3MF que guardan sus propios scripts de post-proceso ya no fallan con `CLI code 237`: esos scripts se ignoran y se
  aplica el que elijas en PrintStash.
- [Laminador de escritorio](#1-abrir-el-archivo-en-tu-laminador-de-escritorio) con ruta del ejecutable y registro del protocolo en Windows.

**Instalación**

- Imágenes Docker propias en GHCR: `printstash-orca` y `orca-worker`.
- [Instalador sin Docker](#instalar-sin-docker-en-linux-o-wsl2-prototipo) para Linux y WSL2.
- [Lanzador de Pinokio](#usar-con-pinokio) para instalar, arrancar, detener y actualizar con botones.
- Ficheros de Compose para la [GPU integrada](#aceleración-gráfica-gpu-integrada-intel-o-amd) en Linux y en WSL2.

**Copias de seguridad**

- Al subir una copia de una biblioteca guardada en otra ruta, PrintStash pregunta si quieres
  [adaptarla a esta instalación](#pasar-la-biblioteca-de-docker).
- Las copias que incluyen datos de telemetría se pueden volver a subir.

**Extensión e identidad**

- [Extensión de navegador](#extensión-de-navegador) propia, publicada en Chrome Web Store.
- Logotipo, pantalla de acceso y [web del proyecto](https://rafaelreyescarmona.github.io/PrintStash-Slice/) propios.
- El aviso de versiones nuevas consulta las de este repositorio, no las del original.

El detalle de los cambios sin publicar está en [CHANGELOG.md](./CHANGELOG.md), que también recoge los del proyecto original.

## Elige cómo instalarlo

| | [Docker](#inicio-rápido-con-docker) | [Linux o WSL2, sin Docker](#instalar-sin-docker-en-linux-o-wsl2-prototipo) | [Pinokio](#usar-con-pinokio) |
| --- | --- | --- | --- |
| Para quién | Servidor o uso diario | Tu PC, desde el terminal | Tu PC, con botones |
| Estado | **Recomendado** | Prototipo | Prototipo |
| Sistema | Docker con Compose | Ubuntu 24.04 o posterior; Windows con WSL2 | Ubuntu 24.04 o posterior; Windows con WSL2 |
| Dirección | <http://localhost:3000> | <http://localhost:3030> | <http://localhost:3030> |
| Cómo se actualiza | `docker compose pull` y `up -d` | `git pull` y repetir la instalación | Botón **Actualizar** |

Las tres necesitan un equipo **x86-64 (AMD64)**: no funcionan en ARM.

## Inicio rápido con Docker

La mejor forma de ponerlo en producción es la imagen Docker generada con el
[`docker-compose.yml`](./docker-compose.yml) de este repositorio. Necesitas **Docker con el plugin Compose**
en un equipo **x86-64 (AMD64)** y espacio para tus archivos.

```bash
mkdir -p printstash-slice && cd printstash-slice &&
curl -fsSL "https://raw.githubusercontent.com/RafaelReyesCarmona/PrintStash-Slice/main/docker-compose.yml" -o docker-compose.yml &&
docker compose up -d
```

Abre **<http://localhost:3000>** (o la IP de tu servidor) y crea la cuenta de administrador.
No hay credenciales por defecto.

> [!WARNING]
> **La primera cuenta registrada es la administradora.** Hasta crearla, usa una red de confianza y restringe el
> acceso. Para acceso remoto configura TLS en un proxy inverso.

El Compose levanta dos contenedores:

| Servicio | Imagen | Función |
| --- | --- | --- |
| `printstash` | `ghcr.io/rafaelreyescarmona/printstash-orca:latest` | PrintStash (API + interfaz), puerto `3000` |
| `orca-worker` | `ghcr.io/rafaelreyescarmona/orca-worker:latest` | Motor de OrcaSlicer, perfiles y post-proceso, puerto `8001` |

Ambos comparten el volumen `printstash` (`/data`). El primero se conecta al segundo con
`ORCA_WORKER_URL=http://orca-worker:8001`.

Notas importantes:

- **Solo AMD64.** El motor de OrcaSlicer y el módulo de StepWeave están compilados para `x86_64`.
- **`latest` sale de `main`:** las imágenes se publican a mano, no con cada cambio, así que pueden ir por detrás de
  `main` e incluir cambios sin versión publicada. Para una instalación estable, fija una versión concreta de la imagen (por *digest*) en tu Compose.
  **Este proyecto está en constante actualización**: consulta [cómo actualizar las imágenes](#mantener-las-imágenes-actualizadas).
- **Cierra el puerto del worker.** El servicio `orca-worker` no tiene autenticación y publica el `8001` en el
  anfitrión. PrintStash lo alcanza por la red interna de Docker, así que puedes eliminar el bloque `ports:` del
  servicio `orca-worker` o limitarlo a `127.0.0.1:8001:8001`.
- **Primera construcción local:** si construyes tú la imagen del worker, el `Dockerfile` descarga la AppImage de
  OrcaSlicer desde [tu fork con vista del post-proceso](https://github.com/RafaelReyesCarmona/OrcaSlicer_Post-processing_view/releases)
  y clona la base de perfiles de [SimplyPrint](https://github.com/SimplyPrint/slicer-profiles-db).

Para opciones avanzadas (PostgreSQL, almacenamiento remoto, SSO, puertos) consulta la
[guía de instalación del proyecto original](https://www.printstash.org/es/docs/getting-started/installation/) y
[`docker-compose.advanced.yml`](./docker-compose.advanced.yml).

### Mantener las imágenes actualizadas

> [!WARNING]
> **PrintStash Slice está en constante actualización.** Se corrigen errores y se añaden funciones con frecuencia, y
> las imágenes `latest` se vuelven a publicar cada cierto tiempo. **Se recomienda actualizar las imágenes Docker
> con regularidad**, siempre **las dos a la vez** (`printstash` y `orca-worker`): comparten el volumen y el formato
> del laminado, y una versión nueva de una con la antigua de la otra puede fallar. Los datos viven en el volumen
> `printstash`, así que actualizar las imágenes no los borra.

**Antes de actualizar**, haz una copia de seguridad en **Ajustes → Copias de seguridad** y guarda el archivo fuera
del servidor. Al arrancar, PrintStash actualiza el esquema de la base de datos a la última versión, y volver a una
imagen antigua después puede no funcionar: si necesitas retroceder, restaura la copia.

Desde la carpeta que contiene tu `docker-compose.yml` (los mismos comandos sirven en Linux y en PowerShell):

```bash
docker compose pull          # descarga las imágenes nuevas de printstash y orca-worker
docker compose up -d         # recrea los contenedores que han cambiado
docker image prune -f        # borra las imágenes antiguas sin uso y libera espacio
```

Después comprueba que todo ha arrancado y vacía la caché del navegador (**Ctrl+F5**), porque la aplicación se
guarda en un *service worker* y puede mostrar la versión anterior:

```bash
docker compose ps
docker compose logs --tail=50 printstash orca-worker
```

Notas:

- **Si usas ficheros adicionales** (por ejemplo, el de GPU), repítelos en cada comando
  (`docker compose -f docker-compose.yml -f docker-compose.gpu-linux.yml pull`) o fíjalos con `COMPOSE_FILE` en un
  `.env`.
- **Si fijaste una versión por *digest*,** `pull` no cambia nada: edita el *digest* (o la etiqueta) en tu Compose y
  ejecuta `docker compose up -d`. Los *digests* se ven con `docker image ls --digests`.
- **El propio `docker-compose.yml` también cambia** (variables de entorno nuevas, por ejemplo). Para ver qué ha
  cambiado, descarga la versión actual a otro nombre y compárala con la tuya antes de sustituirla:
  `curl -fsSL https://raw.githubusercontent.com/RafaelReyesCarmona/PrintStash-Slice/main/docker-compose.yml -o docker-compose.nuevo.yml`
  (en PowerShell, `curl.exe`).
- **Si construyes tú las imágenes** a partir del código: `git pull` y después `docker compose build --pull`
  seguido de `docker compose up -d`.
- **Cambios de cada versión:** revisa las [versiones publicadas](https://github.com/RafaelReyesCarmona/PrintStash-Slice/releases).
  **Ajustes → Acerca de** compara tu versión con la última publicada allí; como `latest` puede ir por delante de
  la última versión publicada, ese aviso no sustituye a actualizar las imágenes de vez en cuando.

### Aceleración gráfica (GPU integrada Intel o AMD)

**La GPU es opcional.** Sin ella, PrintStash Slice funciona igual por CPU, y el laminado de OrcaSlicer va siempre por
CPU. La GPU solo acelera el render de miniaturas y vistas previas del servidor. Actívala únicamente si tu equipo
cumple los requisitos de abajo; en caso contrario no ganas nada y puedes ver avisos en **Ajustes → GPU**.

La imagen ya incluye el runtime (Mesa, Vulkan y EGL). Solo hay que pasar el dispositivo al contenedor `printstash`
con un fichero de Compose adicional:

| Servidor | Fichero | Dispositivo | API gráfica que usa |
| --- | --- | --- | --- |
| **Linux nativo** (recomendado en producción) | `docker-compose.gpu-linux.yml` | `/dev/dri` | Vulkan (controlador `anv` o `radv` de Mesa) |
| Windows con Docker Desktop (WSL2) | `docker-compose.gpu.yml` | `/dev/dxg` y `/usr/lib/wsl` | OpenGL sobre D3D12 (Mesa) |

```bash
# Linux nativo
docker compose -f docker-compose.yml -f docker-compose.gpu-linux.yml up -d

# Windows (WSL2)
docker compose -f docker-compose.yml -f docker-compose.gpu.yml up -d
```

Los dispositivos solo se montan cuando el contenedor **se crea**: tras añadir o quitar el segundo fichero usa
`up -d --force-recreate printstash`; `docker compose restart` no los aplica. Para no olvidar el fichero, crea un
`.env` junto al compose con `COMPOSE_FILE=docker-compose.yml:docker-compose.gpu-linux.yml` (en Windows el
separador es `;`).

#### Requisitos

La GPU debe poder ejecutar **shaders de cálculo**; PrintStash lo comprueba al arrancar con una prueba real
(`canary`) y, si falla, trabaja en CPU.

- **Linux nativo:** `/dev/dri/renderD*` visible en el host (`ls -l /dev/dri`), controlador de Mesa instalado en el
  host y una GPU con Vulkan. Es la ruta que se espera usar en producción. El arranque del contenedor se une solo al
  grupo propietario de `/dev/dri`, no hace falta `group_add`.
- **Windows (WSL2):** Docker Desktop con el motor **WSL 2**, `wsl --update` al día y un **controlador gráfico
  moderno** del fabricante (no el genérico de Windows Update; controladores de 2018 no exponen la GPU a WSL).
  Además, el controlador de Mesa D3D12 debe ofrecer **OpenGL 4.3 o superior**, porque sin él no hay shaders de
  cálculo. Es una ruta «best-effort»: pruébala en tu equipo antes de depender de ella.
- **No funciona con Intel UHD Graphics 620 en WSL2** (probado): Mesa anuncia OpenGL 4.1 y la prueba de cálculo
  falla con `COMPUTE_SHADERS … not supported`. Forzar la versión con `MESA_GL_VERSION_OVERRIDE` provoca un cierre
  del proceso de Mesa, así que no lo uses. En un equipo así deja la GPU desactivada.

#### Comprobar que funciona

1. Abre **Ajustes → GPU** y pulsa **Comprobar de nuevo**. Debe mostrar tu GPU y el render como «vista previa».
2. Si no aparece, el motivo que indica la pantalla orienta la causa:

| Motivo en Ajustes → GPU | Qué significa | Qué hacer |
| --- | --- | --- |
| `No se encontró ningún adaptador` | El contenedor no ve la GPU, o Mesa no consigue abrirla | Recrear el contenedor con el fichero de GPU; en WSL2 actualizar controlador y `wsl --shutdown` |
| `Solo se encontró un adaptador por software` | Solo hay renderizado por CPU (llvmpipe) | Revisar que el dispositivo se monta y que el controlador del host es el de la GPU |
| `El dispositivo falló y se está enfriando` | La GPU se ve pero no pasa la prueba de cálculo, y se reintenta pasado un rato | GPU o controlador sin shaders de cálculo: dejarla en CPU |
| `El runtime de GPU no está instalado` | Falta la librería de GPU en la imagen | Usar la imagen `printstash-orca` de este fork |
| `El servicio de cómputo no está en ejecución o aún está arrancando` | El proceso de GPU todavía no ha iniciado | Esperar unos segundos y pulsar «Comprobar de nuevo» |
| `Todavía sin cualificar` | La política por defecto (`qualified`) mantiene el trabajo en CPU | Los ficheros de GPU fijan `VAULT_COMPUTE_RENDER_POLICY=preview` para evaluarla |

La política `preview` permite evaluar la GPU pero **no certifica** velocidad ni calidad visual: revisa que las
miniaturas y vistas previas salgan bien antes de usarla en producción.

Para volver a CPU, quita el segundo `-f` (y recrea el contenedor) o define `VAULT_COMPUTE_MODE=cpu`.

### Aplicar cambios al Docker local antes de pasar a producción

```powershell
powershell -ExecutionPolicy Bypass -File .\deploy-local.ps1
```

## Instalar sin Docker en Linux o WSL2 (prototipo)

`native/install.sh` instala PrintStash Slice directamente en **Ubuntu 24.04 o posterior, x86-64**, también dentro de
WSL2. No usa contenedores: el laminado llama al ejecutable de OrcaSlicer y después a StepWeave. Necesita unos 5 GB libres.

En Windows, abre primero PowerShell, ejecuta `wsl --install -d Ubuntu-24.04` y entra en Ubuntu. Después, dentro de Linux:

```bash
git clone https://github.com/RafaelReyesCarmona/PrintStash-Slice.git
cd PrintStash-Slice
bash native/install.sh    # pide la contraseña solo si faltan paquetes del sistema
bash native/start.sh      # Ctrl+C lo detiene; también: bash native/stop.sh
```

Abre **<http://localhost:3030>** (en WSL2, desde el navegador de Windows) y crea la cuenta de administrador.

- **Tu StepWeave en Python:** copia `stepweave_bricklayers.py` en `~/.local/share/printstash-slice/` y repite la
  instalación. Debe tener una función `main()`. Sin él se usa el módulo compilado del repositorio.
- **Tu propio OrcaSlicer:** `ORCA_BIN=/ruta/a/OrcaSlicer.AppImage bash native/install.sh`. Debe ser la versión de Linux.
- **Datos:** están en `~/.local/share/printstash-slice/data`. Haz una copia de seguridad antes de actualizar.
- **Actualizar:** detén la aplicación, ejecuta `git pull` y repite `bash native/install.sh`.
- **Desinstalar:** `bash native/uninstall.sh` quita el programa y conserva los datos.
- **Puerto y red:** `PRINTSTASH_PORT=3040` cambia el puerto (usa también los dos siguientes) y
  `PRINTSTASH_BIND=0.0.0.0` abre la aplicación a la red local. Indícalos al ejecutar `native/start.sh`.
- **No incluye** la pasarela de vídeo de las cámaras, el conversor de BGCODE ni los módulos acelerados de la imagen Docker.

## Usar con Pinokio

[Pinokio](https://pinokio.co/) instala, arranca y detiene PrintStash Slice con botones, **sin Docker**. Usa el
[instalador para Linux y WSL2](#instalar-sin-docker-en-linux-o-wsl2-prototipo), con sus mismos requisitos y límites.
No funciona en Mac ni en ARM.

1. **Solo en Windows:** abre PowerShell, ejecuta `wsl --install -d Ubuntu-24.04`, reinicia si lo pide y crea tu usuario de Ubuntu.
2. En Pinokio, abre la pestaña **Download**, pega `https://github.com/RafaelReyesCarmona/PrintStash-Slice` y pulsa **Download**.
3. En **Requirements**, pulsa **Next** si ya tienes Ubuntu 24.04. El botón **Install** de esa pantalla solo abre la guía
   de Microsoft para instalar WSL2; en Linux no lo necesitas.
4. Pulsa **Install**. No hace falta cambiar nada en **Customize** ni activar **Protection**.
5. Espera a que termine. Mientras aparezca **Instalando** en el menú, no cierres Pinokio. Puede pedirte en el terminal la
   contraseña de tu usuario de Linux, para los paquetes del sistema. Ha terminado cuando el terminal muestra
   `PRINTSTASH-READY instalado`. Los avisos amarillos sobre el tamaño de los archivos (*Some chunks are larger than
   500 kB*) son normales.
6. Pulsa **Iniciar**, después **Abrir PrintStash**, y crea la cuenta de administrador.

Pulsa cualquier captura para verla a tamaño completo:

<table>
  <tr>
    <td width="33%" valign="top"><a href="screenshots/25-pinokio_descargar.png"><img src="screenshots/25-pinokio_descargar.png" alt="Pestaña Download de Pinokio con la dirección del repositorio"></a><br><b>Paso 2.</b> Pega la dirección en <b>Download</b>.</td>
    <td width="33%" valign="top"><a href="screenshots/26-pinokio_requisitos.png"><img src="screenshots/26-pinokio_requisitos.png" alt="Requisitos: Ubuntu 24.04, en Windows con WSL2"></a><br><b>Paso 3.</b> Con Ubuntu 24.04 instalado, pulsa <b>Next</b>.</td>
    <td width="33%" valign="top"><a href="screenshots/27-pinokio_instalar.png"><img src="screenshots/27-pinokio_instalar.png" alt="Pantalla Install de PrintStash Slice en Pinokio"></a><br><b>Paso 4.</b> Pulsa <b>Install</b>.</td>
  </tr>
  <tr>
    <td width="33%" valign="top"><a href="screenshots/28-pinokio_progreso.png"><img src="screenshots/28-pinokio_progreso.png" alt="Descarga de uv, Node.js, OrcaSlicer y los perfiles"></a><br><b>Paso 5.</b> Descarga OrcaSlicer y los perfiles.</td>
    <td width="33%" valign="top"><a href="screenshots/29-pinokio_dependencias.png"><img src="screenshots/29-pinokio_dependencias.png" alt="Instalación de las dependencias del backend"></a><br><b>Paso 5.</b> Instala las dependencias y compila la interfaz.</td>
    <td width="33%" valign="top"><a href="screenshots/30-pinokio_instalado.png"><img src="screenshots/30-pinokio_instalado.png" alt="Fin de la instalación, con el mensaje PRINTSTASH-READY instalado"></a><br><b>Paso 5.</b> Termina con <code>PRINTSTASH-READY instalado</code>.</td>
  </tr>
</table>

Ya puedes subir modelos y laminarlos. Para abrir un laminador de escritorio usa mejor **Abrir en el navegador**. Desde
**My Apps** tienes las mismas opciones:

<table>
  <tr>
    <td width="50%" valign="top"><a href="screenshots/31-pinokio_acceso.png"><img src="screenshots/31-pinokio_acceso.png" alt="PrintStash Slice abierto dentro de Pinokio, en la pantalla de acceso"></a><br><b>Acceso.</b> Lo que verás al abrirlo las siguientes veces.</td>
    <td width="50%" valign="top"><a href="screenshots/32-pinokio_biblioteca.png"><img src="screenshots/32-pinokio_biblioteca.png" alt="Un modelo de la biblioteca abierto dentro de Pinokio"></a><br><b>Biblioteca.</b> Tus modelos, dentro de Pinokio.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><a href="screenshots/33-pinokio_menu.png"><img src="screenshots/33-pinokio_menu.png" alt="Menú de PrintStash Slice en My Apps, con la aplicación en marcha"></a><br><b>My Apps.</b> El botón de lista abre el menú, y <b>Stop</b> detiene la aplicación.</td>
    <td width="50%" valign="top"><a href="screenshots/34-pinokio_settings.png"><img src="screenshots/34-pinokio_settings.png" alt="Settings de PrintStash Slice en Pinokio, con el puerto, la red y la distribución"></a><br><b>Settings.</b> Puerto, red, distribución y carpeta de datos.</td>
  </tr>
</table>

En **Settings**, en el menú de la aplicación, puedes cambiar estos valores. Pulsa **Save** para guardarlos; se aplican
en el siguiente arranque:

| Variable | Por defecto | Qué controla |
| --- | --- | --- |
| `PRINTSTASH_PORT` | `3030` | Puerto local; usa también los dos siguientes |
| `PRINTSTASH_BIND` | `127.0.0.1` | `0.0.0.0` lo abre a la red local (crea antes la cuenta de administrador) |
| `PRINTSTASH_DISTRO` | `Ubuntu-24.04` | Distribución de WSL2, solo en Windows |
| `PRINTSTASH_DATA` | vacío | Carpeta de datos dentro de Linux; vacío usa `~/.local/share/printstash-slice/data` |
| `ORCA_BIN` | vacío | Ruta dentro de Linux a tu propio OrcaSlicer; se aplica también al instalar |

- **Datos:** están dentro de Linux, en `~/.local/share/printstash-slice/data`, y no en la carpeta de Pinokio. En
  Windows, eliminar la distribución de WSL2 también los borra.
- **Detén la aplicación con *Stop* antes de cerrar Pinokio.**
- **Actualizar** trae la última versión del repositorio y repite la instalación. Haz antes una copia de seguridad.
- **Desinstalar** quita el programa y conserva los datos. Hazlo antes de borrar la aplicación en Pinokio.
- **Ya lo usas con Docker:** esta instalación empieza con una biblioteca vacía y no toca la de Docker. Para traerla,
  sigue los pasos de [pasar la biblioteca de Docker](#pasar-la-biblioteca-de-docker).

## Pasar la biblioteca de Docker

Hay dos formas.

**Con una copia de seguridad.** Sirve para cualquier instalación que guarde la biblioteca en otra carpeta, no solo Docker:

1. En la instalación de origen, entra en **Ajustes → Copias de seguridad**, crea una copia y descárgala. No le cambies el nombre.
2. En la nueva, pulsa **Subir copia**. Si la biblioteca estaba en otra ruta (por ejemplo, `/data`), PrintStash enseña las
   dos rutas y pregunta si quieres adaptarla:
   - **No:** la copia no se importa.
   - **Sí, adaptarla:** cambia las rutas dentro de la copia (`manifest.json` y base de datos) y la guarda. El archivo que
     tienes descargado no se modifica.
3. Pulsa **Restaurar** en esa copia. Reemplaza la biblioteca actual. Después entra con el usuario y la contraseña de origen.

La copia no incluye la clave que cifra las credenciales, así que tendrás que volver a escribir las de impresoras, cámaras,
notificaciones y otros servicios. Tampoco incluye los perfiles propios de OrcaSlicer ni los ajustes de StepWeave.

**Copiando la carpeta `/data` completa.** Lo conserva todo, también las credenciales, los perfiles propios y StepWeave:

1. Detén PrintStash en Pinokio (o con `native/stop.sh`). En la carpeta de tu `docker-compose.yml` (PowerShell o Linux):

   ```bash
   docker compose stop
   docker run --rm --volumes-from "$(docker compose ps -aq printstash)" -v "${PWD}:/salida" alpine tar czf /salida/printstash-datos.tar.gz -C /data .
   ```

2. Dentro de Linux (en Windows, `wsl -d Ubuntu-24.04`), en la carpeta donde está ese archivo:

   ```bash
   sudo mkdir /data && sudo tar xzf printstash-datos.tar.gz -C /data && sudo chown -R "$(id -u):$(id -g)" /data
   ```

3. Pon `PRINTSTASH_DATA=/data` en **Settings** de la aplicación en Pinokio, o delante de `bash native/start.sh`, y arranca.
   Entra con tu usuario y contraseña de Docker.

El volumen de Docker no se modifica. No uses las dos instalaciones a la vez: desde ese momento son bibliotecas distintas.
Guarda `printstash-datos.tar.gz` en un lugar seguro, porque contiene la clave y tus credenciales cifradas.

## Laminar con OrcaSlicer Web

El laminado se hace desde la propia ficha del modelo, sin salir de PrintStash Slice.

**1. Abre el archivo en el laminador.** En el detalle de un modelo, la pestaña **Archivos** muestra el archivo
fuente (aquí, un 3MF) con el botón **Abrir en el laminador**:

![Ficha de un modelo con su archivo fuente](screenshots/21-ficha_pieza.png)

**2. Elige OrcaSlicer Web.** El menú incluye tu laminador de escritorio preferido, **OrcaSlicer Web** y la
descarga del archivo original. OrcaSlicer Web abre un panel con el motor de OrcaSlicer ejecutándose en tu servidor:

![Menú «Abrir en el laminador» con la opción OrcaSlicer Web](screenshots/22-menu_laminar.png)

**3. Configura y lamina.** En el panel:

1. **Elige la impresora** de tu lista de impresoras instaladas.
2. **Elige filamento y proceso/calidad.** Solo se listan los compatibles con la impresora. Los perfiles que has
   modificado aparecen marcados con ★.
3. **Ajusta lo que necesites** en las pestañas *Calidad y paredes*, *Relleno*, *Velocidad*, *Temp. y flujo*,
   *Soportes / Brim* y *StepWeave*, sin tocar los perfiles originales.
4. Pulsa **Laminar**. El resultado aparece en una **vista previa de G-code por capas** (paredes exteriores e
   interiores, relleno, superficies superiores y soportes), con el tiempo y el filamento estimados, y la opción de
   mostrar los desplazamientos.
5. **Volver a laminar** si quieres cambiar algo, o **Adjuntar a ficha del modelo** para guardar el G-code como
   una nueva revisión del modelo. El desplegable permite elegir entre adjuntarlo o **descargar el archivo
   `.gcode`**.

![Panel OrcaSlicer Web — Laminado y Ajuste Fino, con la vista previa del G-code](screenshots/23-laminado.png)

**4. El G-code queda en la ficha.** Al adjuntarlo, aparece como revisión del modelo y se ve en la pestaña
**G-code** de la vista previa, con el control de capas, la opción *Solo esta capa* y la leyenda de características
(pared exterior e interior, relleno sólido y disperso, puentes, soportes…):

![El G-code laminado incorporado a la ficha del modelo](screenshots/24-laminado_incorporado.png)

### Vídeos

Grabaciones de la vista previa del G-code en PrintStash Slice (también en la
[página del proyecto](https://rafaelreyescarmona.github.io/PrintStash-Slice/#demostracion)):

| [![Vista general del G-code](site/assets/video/01-vista-general-gcode.jpg)](site/assets/video/01-vista-general-gcode.mp4) | [![Generación con BrickLayers](site/assets/video/02-generacion-bricklayers.jpg)](site/assets/video/02-generacion-bricklayers.mp4) | [![Generación con StepWeave](site/assets/video/03-generacion-stepweave.jpg)](site/assets/video/03-generacion-stepweave.mp4) |
| :---: | :---: | :---: |
| **Vista general del G-code**: orbitar, capas y características | **Generación con BrickLayers**: recorrido por capas | **Generación con StepWeave**: recorrido por capas |

### Espacio ocupado por los laminados

Un G-code recién laminado es **temporal** hasta que lo adjuntas a un modelo. Para que no se acumule en el volumen
de Docker:

- Al pulsar **Volver a laminar** el resultado anterior de ese archivo se sustituye: nunca hay más de uno por archivo.
- Al **adjuntar** a la ficha del modelo, la copia temporal se borra.
- Al **cerrar el laminador** (o la pestaña) sin adjuntar, el resultado se descarta.
- Lo que aun así quede atrás **caduca** y un barrido periódico lo elimina.
- El worker borra siempre su carpeta de trabajo, tanto si el laminado termina bien como si falla, y un laminado que se
  cuelga se cancela por tiempo con todos sus procesos.
- No se puede lanzar otro laminado del mismo archivo mientras uno está en curso (respuesta 409), y el número de
  laminados simultáneos está limitado (respuesta 429, «inténtalo de nuevo en unos segundos»).

Los límites se ajustan con variables de entorno en el `docker-compose.yml`:

| Servicio | Variable | Por defecto | Qué controla |
| --- | --- | --- | --- |
| `printstash` | `SLICER_STAGING_TTL_MINUTES` | `360` | Minutos que se conserva un G-code sin adjuntar |
| `printstash` | `SLICER_MAX_CONCURRENT` | `2` | Laminados simultáneos aceptados |
| `printstash` | `SLICER_TIMEOUT_SECONDS` | `600` | Espera máxima al worker |
| `orca-worker` | `ORCA_MAX_CONCURRENT_JOBS` | `2` | Laminados simultáneos en el worker |
| `orca-worker` | `ORCA_SLICE_TIMEOUT_S` | `590` | Tiempo máximo de un laminado antes de cancelarlo |
| `orca-worker` | `ORCA_STALE_JOB_MINUTES` | `60` | Antigüedad a partir de la cual se borran carpetas de trabajo olvidadas |

Los resultados se guardan en `staging/slicer` dentro del volumen de datos; los de versiones anteriores, que estaban en
`staging/`, también se limpian al caducar.

### Perfiles

- Los perfiles de impresora, filamento y proceso proceden de la base de datos pública de
  [SimplyPrint](https://github.com/SimplyPrint/slicer-profiles-db), que se incluye en la imagen del worker.
- Puedes **guardar perfiles propios** de filamento y de proceso a partir de cualquier perfil base y con tus
  ajustes. Se guardan en `/data/custom_profiles` (dentro del volumen de PrintStash, así que sobreviven a las
  actualizaciones del contenedor) y se pueden actualizar o eliminar desde el mismo panel.
- La herencia de perfiles (`inherits`) se resuelve en el worker antes de llamar a OrcaSlicer.

## Añadir una impresora e imprimir directamente

Con la impresora configurada, PrintStash Slice le envía el G-code por la red local: sin tarjeta SD y sin volver a
laminar. Cada revisión guarda en la ficha del modelo su G-code y los ajustes con los que se laminó, así que puedes
**repetir la impresión que ya sabes que sale bien**. La gestión de impresoras viene del PrintStash original y funciona
igual en este fork.

### 1. Añadir la impresora

Necesitas una cuenta de administrador, y que el servidor de PrintStash Slice llegue a la impresora por la red local.

1. Abre **Impresoras** en la barra lateral y pulsa **Añadir impresora**.
2. Escribe un **nombre** y elige la **integración**. El formulario pide los datos de cada una:

   | Integración | Qué necesitas |
   | --- | --- |
   | **Moonraker / Klipper** | URL, por ejemplo `http://192.168.1.50:7125`. Clave API solo si Moonraker la exige |
   | **Elegoo Neptune 4** (4, Pro, Plus y Max) | URL de su Moonraker. Clave API opcional |
   | **PrusaLink** (beta) | URL, y usuario y contraseña o clave API heredada |
   | **OctoPrint** (beta) | URL y clave API |
   | **Bambu LAN** (beta) | IP, número de serie y código de acceso LAN |
   | **Elegoo Centauri Carbon** (beta) | IP. Se recomienda el ID de la placa principal |
   | **Elegoo Centauri Carbon 2** (beta) | IP y código de acceso, con *LAN Only* activado en la impresora |

3. Si quieres, pulsa **Elegir modelo de impresora** para que aparezca su imagen.
4. Pulsa **Añadir impresora**. Este es el formulario relleno para una Sovol SV06 con Klipper:

   ![Formulario Añadir impresora relleno para una Sovol SV06 con Klipper, con la URL de Moonraker](screenshots/39-impresoras_formulario.png)

Cuando conecte, la verás en la lista con su estado y sus temperaturas:

![Lista de impresoras con una Sovol SV06 conectada por Moonraker y el botón Añadir impresora](screenshots/35-impresoras_lista.png)

> [!TIP]
> Usa la **dirección IP** de la impresora. Los nombres terminados en `.local` no suelen funcionar desde el contenedor
> de Docker. Reserva esa IP en el router para que no cambie. En Klipper, el puerto `7125` es el de Moonraker; si entras
> por Mainsail o Fluidd, suele servir también la dirección sin puerto, como en la captura.

### 2. Enviar el modelo a la impresora

1. Abre la ficha del modelo, entra en la pestaña **Impresión** y pulsa **Preparar impresión**.
2. En el diálogo, comprueba la **revisión** y elige la impresora en **Destino**.
3. Decide si la impresión empieza sola con la casilla **Iniciar después de cargar**, que está desactivada por defecto:

   | Casilla | Botón | Qué hace |
   | --- | --- | --- |
   | Sin marcar | **Enviar a impresora** | Solo envía el archivo. Después, inicia la impresión desde la impresora |
   | Marcada | **Enviar e iniciar impresión** | Envía el archivo y la impresora empieza a imprimir |

<table>
  <tr>
    <td width="33%" valign="top"><a href="screenshots/40-impresion_ficha.png"><img src="screenshots/40-impresion_ficha.png" alt="Pestaña Impresión de la ficha de un modelo, con el botón Preparar impresión"></a><br><b>1.</b> En la ficha, <b>Impresión → Preparar impresión</b>.</td>
    <td width="33%" valign="top"><a href="screenshots/41-impresion_enviar.png"><img src="screenshots/41-impresion_enviar.png" alt="Diálogo Preparar impresión con la casilla Iniciar después de cargar sin marcar y el botón Enviar a impresora"></a><br><b>2.</b> Sin marcar la casilla: <b>Enviar a impresora</b> solo envía el archivo.</td>
    <td width="33%" valign="top"><a href="screenshots/42-impresion_iniciar.png"><img src="screenshots/42-impresion_iniciar.png" alt="Diálogo Preparar impresión con la casilla Iniciar después de cargar marcada y el botón Enviar e iniciar impresión"></a><br><b>3.</b> Con la casilla marcada: <b>Enviar e iniciar impresión</b>.</td>
  </tr>
</table>

Con **Añadir a la cola**, en la parte superior del diálogo, el trabajo queda en la cola de impresión.

También puedes hacerlo desde la **Biblioteca**: selecciona el modelo, elige la revisión y la impresora en el panel
lateral y pulsa **Enviar a impresora**. Se abre un diálogo con las mismas opciones:

![Ficha de MultiBenchy con la revisión 2, la impresora elegida y el botón Enviar a impresora](screenshots/36-impresoras_enviar.png)

> [!WARNING]
> Antes de iniciar, comprueba que la cama está libre y que el filamento cargado es el de la revisión. Envía solo G-code
> laminado para esa impresora: PrintStash no verifica que sea seguro para ella.

### 3. Repetir la impresión que salió bien

1. Cuando una impresión salga bien, usa **Registrar resultado** en la ficha del modelo para anotarlo en su historial.
2. Pulsa **Recomendar** en esa revisión. Desde entonces es la que aparece elegida al abrir el modelo.
3. La próxima vez, pulsa **Preparar impresión** y elige la impresora. Se envía el mismo G-code, con la misma altura de
   capa, temperaturas, velocidades y relleno.

Si pruebas otros ajustes, [lamina de nuevo](#laminar-con-orcaslicer-web) y adjunta el resultado: se guarda como otra
revisión, y la recomendada no cambia hasta que tú lo decidas.

### 4. Seguir la impresión

Abre la impresora desde la lista para ver el trabajo actual y las temperaturas en directo. Con Moonraker también puedes
mover los ejes, ajustar el ventilador, la velocidad y el flujo, y usar la consola y las macros:

![Página de estado de la Sovol SV06 con temperaturas, movimiento de ejes, consola y macros](screenshots/37-impresoras_estado.png)

Si la impresora tiene cámara, añádela en **Ajustes → Cámaras** dentro de su página. Después la verás en la pestaña
**Cámaras**, como captura o en directo:

![Pestaña Cámaras de la Sovol SV06 con la imagen de la cama de impresión](screenshots/38-impresoras_camara.png)

Más detalles, en inglés: [qué admite cada integración](docs/provider-support.md) y
[cámaras compatibles](docs/cameras.md).

## StepWeave y BrickLayers

El post-proceso de [**StepWeave on BrickLayers**](https://github.com/RafaelReyesCarmona/StepWeave-on-BrickLayers)
está integrado en el worker y se aplica al G-code recién generado, antes de mostrarlo en la vista previa:

- **BrickLayers** (idea original de [GeekDetour](https://github.com/GeekDetour/BrickLayers)) desplaza la altura Z
  de los perímetros en un patrón escalonado, como un muro de ladrillos, para evitar planos de rotura continuos
  en las paredes.
- **StepWeave** aplica un principio parecido al relleno sólido: alterna líneas a la altura Z base y a Z + un
  pequeño desplazamiento, de modo que al rotar la capa siguiente se cruzan formando una micro-malla. Según el
  autor del script, mejora el enclavamiento entre capas; es una afirmación del autor, no una medición de este
  proyecto.

![Opciones de StepWeave on BrickLayers](screenshots/20-stepweave_bricklayers_options.png)

Puedes ver el resultado en los vídeos de [BrickLayers](site/assets/video/02-generacion-bricklayers.mp4) y de
[StepWeave](site/assets/video/03-generacion-stepweave.mp4) (recorrido por capas del G-code generado).

La pestaña **StepWeave** permite activar o desactivar el post-proceso y configurarlo; **Guardar configuración**
la conserva en `/data/slicer/stepweave_config.json` y **Valores por defecto** la restablece:

| Opción | Valor por defecto | Para qué sirve |
| --- | --- | --- |
| Activar StepWeave | activado | Activa o desactiva todo el post-proceso |
| Capa de inicio | `3` | Primera capa en la que se aplica BrickLayers |
| Multiplicador de extrusión | `1,05` | Se aplica a las líneas procesadas |
| Diámetro de boquilla (mm) | `0,4` | Calcula el desplazamiento seguro |
| Entrelazar superficies inferiores | activado | Alterna Z en el relleno sólido |
| Entrelazar última capa superior | desactivado | Requiere superficies inferiores |
| Detectar puentes y omitir BrickLayers | desactivado | Evita BrickLayers en capas donde los puentes pueden fallar |
| Proteger puentes | activado | Imprime los puentes tras los perímetros desplazados |
| Capas ignoradas / Rangos | vacío | Lista (`10, 15, 21`) o pares inicio,fin (`1,10,40,43`) a excluir |

**Recomendaciones del script:** usa el orden de paredes *Interior/Exterior* y el generador de paredes *Classic*
(Arachne puede producir bucles huérfanos), y en Bambu Lab X1C desactiva *Arc fitting* en *Calidad → Precisión*.
El soporte de arcos del script está desactivado por ahora. Consulta el
[repositorio de StepWeave](https://github.com/RafaelReyesCarmona/StepWeave-on-BrickLayers) para el detalle.

## Laminador externo y personalización

El laminado integrado no te obliga a usarlo: puedes seguir con tu laminador de escritorio o personalizar el motor.

### 1. Abrir el archivo en tu laminador de escritorio

El menú **Abrir en el laminador** admite **OrcaSlicer**, **Bambu Studio** y **PrusaSlicer** mediante su protocolo de
URL (`orcaslicer://`, `bambustudio://`, `prusaslicer://`).

- Marca uno como **preferido** y PrintStash lo usará por defecto.
- **Volver a detectar laminadores** comprueba cuáles tiene registrados tu sistema.
- En Windows, con un laminador portable o instalado en otra ruta, la llave inglesa abre la configuración: indica la
  **ruta completa del `.exe`** y descarga el archivo `.reg` que registra (o elimina) el protocolo. Las rutas se
  guardan en el navegador.
- Requiere que el protocolo esté registrado y que el laminador pueda acceder a la dirección de tu servidor (y a su
  certificado, si usas HTTPS). Si no se abre, descarga el archivo original.

![Menú de laminadores externos, con laminador preferido y detección](screenshots/18-option-slicer.png)

### 2. Usar otro motor de laminado

La API de PrintStash habla con el worker a través de la variable **`ORCA_WORKER_URL`**
(por defecto `http://orca-worker:8001`). Cámbiala para apuntar a otra instancia del worker, por ejemplo con otra
versión de OrcaSlicer o más recursos. La API del worker (`/slice`, `/profiles`, `/scripts`…) está definida en
[`orca-worker/main.py`](./orca-worker/main.py).

> [!IMPORTANT]
> PrintStash y el worker intercambian **rutas de archivo**, no los archivos: el worker debe montar el mismo
> volumen `/data` que PrintStash. Un worker en otra máquina necesita ese volumen compartido (por ejemplo, NFS).

### 3. Añadir tus propios scripts de post-proceso

El worker lista los scripts `.py`, `.sh` y `.pl` de la carpeta indicada por `ORCA_SCRIPTS_DIR`
(por defecto `/opt/orca/post_scripts`) y el panel te deja elegir uno al laminar. Una línea `DESC:` en las primeras
ocho líneas del script se muestra como descripción. Para añadir los tuyos, monta una carpeta en el worker:

```yaml
  orca-worker:
    environment:
      ORCA_SCRIPTS_DIR: /scripts
    volumes:
      - printstash:/data
      - ./mis-scripts:/scripts:ro
```

> [!CAUTION]
> Los scripts se ejecutan con los permisos del contenedor del worker. Añade solo scripts que hayas revisado.
> Al cambiar `ORCA_SCRIPTS_DIR` dejas de ver los scripts incluidos (StepWeave + BrickLayers) salvo que los copies
> a tu carpeta.

## Extensión de navegador

La extensión **PrintStash Slice** (carpeta [`browser-extension/`](browser-extension)) envía modelos de
MakerWorld, Printables, Thingiverse y otras fuentes a *Importaciones pendientes*.

**[Instalar desde Chrome Web Store](https://chromewebstore.google.com/detail/printstash-slice/mokoaldodohoihdpohjjmblceamicpeo)**

Después, emparéjala con tu servidor desde **Ajustes → Importaciones**. Consulta
[`browser-extension/INSTALL.md`](browser-extension/INSTALL.md) para el emparejamiento, la instalación
manual y las actualizaciones, y la [política de privacidad](https://rafaelreyescarmona.github.io/PrintStash-Slice/extension-privacy.html).

## Documentación

- Este fork: la [web del proyecto](https://rafaelreyescarmona.github.io/PrintStash-Slice/) y esta página.
- Hook nativo de OrcaSlicer de escritorio hacia PrintStash: [`docs/orcaslicer.md`](docs/orcaslicer.md).
- Todo lo demás (biblioteca, impresoras, costes, copias de seguridad, usuarios y permisos, API):
  [documentación de PrintStash](https://www.printstash.org/es/docs/) y [`docs/`](docs/README.md).

## Estado y limitaciones

- **Novedades de este fork:** son recientes y han tenido poca validación fuera de la instalación del autor. Revisa
  siempre el G-code antes de imprimir: PrintStash no verifica que sea seguro para tu impresora.
- **Solo AMD64** para el worker y StepWeave.
- **La instalación sin Docker es un prototipo.** Se ha probado en Ubuntu 24.04, también con Pinokio; en Windows con WSL2
  ha tenido muy poca validación.
- El motor es una compilación de OrcaSlicer 2.6.0-dev con la modificación de vista previa del post-proceso, no la
  versión estable.
- El laminado usa un perfil de filamento y un proceso por trabajo; el panel no es un editor 3D de la placa.
- Las integraciones de impresoras (Moonraker/Klipper, Bambu LAN, PrusaLink, OctoPrint, Elegoo) son las del proyecto
  original; consulta su [guía de impresoras](https://www.printstash.org/es/docs/guides/printers/).

## Contribuir y seguridad

Para incidencias sobre el laminado, StepWeave u OrcaSlicer Web, abre una
[incidencia en este repositorio](https://github.com/RafaelReyesCarmona/PrintStash-Slice/issues). Para el resto,
usa el proyecto original y lee [CONTRIBUTING.md](./CONTRIBUTING.md). Vulnerabilidades: [SECURITY.md](./SECURITY.md).

## Licencia y créditos

PrintStash Slice se distribuye bajo la [**Elastic License 2.0**](./LICENSE), la misma que el proyecto original:
puedes usarlo, copiarlo, modificarlo y autoalojarlo, incluso en tu empresa, pero **no** ofrecerlo a terceros como
servicio alojado o gestionado ni eliminar sus avisos y claves de licencia.

Créditos:

- [**PrintStash**](https://github.com/xiao-villamor/PrintStash), de xiao-villamor y colaboradores: la base de este fork.
- [**OrcaSlicer**](https://github.com/OrcaSlicer/OrcaSlicer) (AGPL-3.0), motor de laminado; se ejecuta como programa
  independiente, en el contenedor del worker o en tu Linux.
- [**OrcaSlicer Post-processing view**](https://github.com/RafaelReyesCarmona/OrcaSlicer_Post-processing_view): fork de
  OrcaSlicer que muestra el resultado del post-proceso en la vista previa.
- [**StepWeave on BrickLayers**](https://github.com/RafaelReyesCarmona/StepWeave-on-BrickLayers), fork de
  [BrickLayers](https://github.com/GeekDetour/BrickLayers) de GeekDetour.
- [**SimplyPrint slicer-profiles-db**](https://github.com/SimplyPrint/slicer-profiles-db): base de perfiles. La idea
  de laminar en la nube con el motor de OrcaSlicer está inspirada en el
  [panel de control de SimplyPrint](https://simplyprint.io/es/features/control-panel); este proyecto no está
  afiliado a SimplyPrint.

*PrintStash* es el nombre del proyecto original (ver [TRADEMARKS.md](./TRADEMARKS.md)). «PrintStash Slice» es un
fork independiente y no representa al proyecto original.
