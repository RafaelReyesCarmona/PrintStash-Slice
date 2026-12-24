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

[**Inicio rápido**](#inicio-rápido-con-docker) · [**Laminar con OrcaSlicer Web**](#laminar-con-orcaslicer-web) · [**StepWeave y BrickLayers**](#stepweave-y-bricklayers) · [**Laminador externo**](#laminador-externo-y-personalización) · [**Web del proyecto**](https://rafaelreyescarmona.github.io/PrintStash-Slice/)

</div>

> [!NOTE]
> **Este repositorio es un fork de [PrintStash](https://github.com/xiao-villamor/PrintStash)**, creado por
> xiao-villamor y publicado bajo la Elastic License 2.0. Todo lo que no está descrito como novedad en este
> documento (biblioteca, revisiones, costes, impresoras, copias de seguridad…) es del proyecto original y
> se documenta en [printstash.org](https://www.printstash.org/es/). Este fork no está afiliado ni respaldado
> por el proyecto original. Consulta [Licencia y créditos](#licencia-y-créditos).

## Qué añade este fork

| | PrintStash (original) | **PrintStash Slice** |
| --- | --- | --- |
| Biblioteca, revisiones de G-code, costes, impresoras, copias de seguridad | ✅ | ✅ (sin cambios) |
| Laminar un modelo desde la propia aplicación | — | ✅ **OrcaSlicer Web** |
| Ajuste fino del perfil (calidad, relleno, velocidad, temperatura, soportes) antes de laminar | — | ✅ |
| Vista previa del G-code por capas, con tiempo y filamento estimados | ✅ (G-code ya existente) | ✅ también del recién laminado |
| Post-proceso **StepWeave + BrickLayers** integrado | — | ✅ |
| Perfiles de impresora, filamento y proceso (base de perfiles de SimplyPrint) y perfiles propios guardables | — | ✅ |
| Adjuntar el G-code laminado al modelo como revisión | manual | ✅ en un clic |
| Abrir el archivo en un laminador de escritorio y configurarlo | ✅ | ✅ con ruta de ejecutable personalizada |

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
- **`latest` sigue a `main`:** las imágenes se reconstruyen en cada push a `main` y pueden incluir cambios sin
  publicar. Para una instalación estable, fija una versión concreta de la imagen (por *digest*) en tu Compose.
- **Cierra el puerto del worker.** El servicio `orca-worker` no tiene autenticación y publica el `8001` en el
  anfitrión. PrintStash lo alcanza por la red interna de Docker, así que puedes eliminar el bloque `ports:` del
  servicio `orca-worker` o limitarlo a `127.0.0.1:8001:8001`.
- **Primera construcción local:** si construyes tú la imagen del worker, el `Dockerfile` descarga la AppImage de
  OrcaSlicer desde [tu fork con vista del post-proceso](https://github.com/RafaelReyesCarmona/OrcaSlicer_Post-processing_view/releases)
  y clona la base de perfiles de [SimplyPrint](https://github.com/SimplyPrint/slicer-profiles-db).

Para opciones avanzadas (PostgreSQL, almacenamiento remoto, SSO, puertos) consulta la
[guía de instalación del proyecto original](https://www.printstash.org/es/docs/getting-started/installation/) y
[`docker-compose.advanced.yml`](./docker-compose.advanced.yml).

## Laminar con OrcaSlicer Web

En el detalle de un modelo, el menú **Abrir en el laminador** incluye ahora **OrcaSlicer Web**. Abre un panel
con el motor de OrcaSlicer ejecutándose en tu servidor:

![Menú «Abrir en el laminador» con la opción OrcaSlicer Web](screenshots/18-option-slicer.png)

1. **Elige la impresora** de tu lista de impresoras instaladas.
2. **Elige filamento y proceso/calidad.** Solo se listan los compatibles con la impresora. Los perfiles que has
   modificado aparecen marcados con ★.
3. **Ajusta lo que necesites** en las pestañas *Calidad y paredes*, *Relleno*, *Velocidad*, *Temp. y flujo*,
   *Soportes / Brim* y *StepWeave*, sin tocar los perfiles originales.
4. Pulsa **Laminar**. El resultado aparece en una **vista previa de G-code por capas** (paredes exteriores e
   interiores, relleno, superficies superiores y soportes), con el tiempo y el filamento estimados, y la opción de
   mostrar los desplazamientos.
5. **Volver a laminar** si quieres cambiar algo, o **Adjuntar a ficha del modelo** para guardar el G-code como
   una nueva revisión del modelo (o descargarlo desde el desplegable).

![Panel OrcaSlicer Web — Laminado y Ajuste Fino](screenshots/19-orcaslicer_web.png)

### Perfiles

- Los perfiles de impresora, filamento y proceso proceden de la base de datos pública de
  [SimplyPrint](https://github.com/SimplyPrint/slicer-profiles-db), que se incluye en la imagen del worker.
- Puedes **guardar perfiles propios** de filamento y de proceso a partir de cualquier perfil base y con tus
  ajustes. Se guardan en `/data/custom_profiles` (dentro del volumen de PrintStash, así que sobreviven a las
  actualizaciones del contenedor) y se pueden actualizar o eliminar desde el mismo panel.
- La herencia de perfiles (`inherits`) se resuelve en el worker antes de llamar a OrcaSlicer.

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
MakerWorld, Printables, Thingiverse y otras fuentes a *Importaciones pendientes*. Consulta
[`browser-extension/INSTALL.md`](browser-extension/INSTALL.md) para instalarla, actualizarla y
publicarla en Chrome Web Store, y la [política de privacidad](https://rafaelreyescarmona.github.io/PrintStash-Slice/extension-privacy.html).

## Documentación

- Este fork: la [web del proyecto](https://rafaelreyescarmona.github.io/PrintStash-Slice/) y esta página.
- Hook nativo de OrcaSlicer de escritorio hacia PrintStash: [`docs/orcaslicer.md`](docs/orcaslicer.md).
- Todo lo demás (biblioteca, impresoras, costes, copias de seguridad, usuarios y permisos, API):
  [documentación de PrintStash](https://www.printstash.org/es/docs/) y [`docs/`](docs/README.md).

## Estado y limitaciones

- **Novedades de este fork:** son recientes y han tenido poca validación fuera de la instalación del autor. Revisa
  siempre el G-code antes de imprimir: PrintStash no verifica que sea seguro para tu impresora.
- **Solo AMD64** para el worker y StepWeave.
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
  independiente en el contenedor del worker.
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
