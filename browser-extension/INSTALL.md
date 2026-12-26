# Extensión PrintStash Slice: instalar, actualizar y publicar

La extensión envía modelos de MakerWorld, Printables, Thingiverse y otras fuentes
a **Importaciones pendientes** de tu servidor PrintStash Slice. Esta guía cubre
tres cosas: instalarla, actualizarla y publicarla en Chrome Web Store.

## Instalar

### Desde Chrome Web Store (recomendado)

Abre la [ficha de **PrintStash Slice**](https://chromewebstore.google.com/detail/printstash-slice/mokoaldodohoihdpohjjmblceamicpeo)
y pulsa **Añadir a Chrome**. Chrome instala las versiones nuevas automáticamente.

Si ya la tenías instalada a mano, quita esa copia en `chrome://extensions` y empareja
de nuevo la de la tienda: Chrome las trata como extensiones distintas.

### Instalación manual (sin tienda)

1. Descarga `printstash-browser-extension-<versión>-chrome.zip`: desde **GitHub →
   Actions → CI → Browser extension → Artifacts**, o desde una _Release_ si la has
   adjuntado.
2. Descomprímelo en una carpeta **fija** (por ejemplo `C:\Extensiones\printstash-slice`).
   Chrome carga la extensión desde esa carpeta; si la mueves o la borras, deja de funcionar.
3. Abre `chrome://extensions`, activa **Modo de desarrollador** y pulsa
   **Cargar descomprimida**. Elige la carpeta del paso 2.
4. Fija el icono con el puzle de la barra de Chrome.

### Emparejar con tu servidor

1. En PrintStash Slice, entra en **Ajustes → Importaciones** y crea un código de emparejamiento.
2. Abre la extensión, escribe la URL de tu servidor (por ejemplo `http://localhost:3000`)
   y el código, y pulsa **Pair browser**. El código caduca y se usa una vez.
3. Abre la página de un modelo, pulsa la extensión y envíalo a **Importaciones pendientes**.

## Actualizar

- **Instalada desde la tienda:** Chrome la actualiza sola, normalmente en pocas horas
  tras la aprobación. Para forzarlo: `chrome://extensions` → **Actualizar**.
- **Instalada a mano:** descarga el ZIP nuevo, **sobrescribe el contenido de la misma
  carpeta** y en `chrome://extensions` pulsa el icono de recarga de la extensión.
  Al conservar la carpeta, se mantiene el emparejamiento. Si cambias de carpeta, Chrome la
  trata como otra extensión y tendrás que emparejar de nuevo.

## Publicar en Chrome Web Store

La ficha, los textos, los permisos y las instrucciones para el revisor están en
[CHROME-WEB-STORE.md](CHROME-WEB-STORE.md). Resumen del proceso:

### Primera publicación

1. Crea una cuenta en el [panel de desarrolladores](https://chrome.google.com/webstore/devconsole)
   (alta única de 5 USD y verificación en dos pasos en la cuenta de Google).
2. Genera el ZIP desde `browser-extension/`:
   ```bash
   pnpm install --frozen-lockfile
   pnpm package:chrome
   ```
   El archivo queda en `.output/printstash-browser-extension-<versión>-chrome.zip`.
3. En el panel pulsa **Nuevo elemento** y sube ese ZIP.
4. Completa la ficha con los textos de `CHROME-WEB-STORE.md`: nombre **PrintStash Slice**,
   resumen, descripción, categoría, idioma, el icono de 128 × 128, al menos una captura
   (1280 × 800 o 640 × 400) y la imagen promocional de 440 × 280.
5. En **Privacy**: finalidad única, justificación de cada permiso, datos que se tratan
   y la URL de privacidad:
   `https://rafaelreyescarmona.github.io/PrintStash-Slice/extension-privacy.html`
   (se publica con la web de GitHub Pages; comprueba que carga sin iniciar sesión).
6. En **Test instructions** pega las instrucciones del revisor y, si Google lo pide,
   un servidor de prueba accesible desde internet con un usuario limitado.
7. Elige la distribución (pública, o no listada si solo la usarás tú) y pulsa
   **Enviar a revisión**. La revisión suele tardar de unas horas a varios días.

### Publicar una actualización

1. Sube la versión en `browser-extension/package.json` (por ejemplo `0.14.2` → `0.14.3`).
   La tienda rechaza un ZIP con una versión igual o menor que la publicada.
2. Ejecuta `pnpm package:chrome` y comprueba que pasa.
3. En el panel, abre el elemento → **Paquete → Subir nuevo paquete** y sube el ZIP.
4. Revisa la ficha y **Enviar a revisión**. Tras la aprobación, los usuarios reciben
   la versión nueva automáticamente.
5. Adjunta el mismo ZIP a la _Release_ de GitHub para quien instale a mano.

### Enlace a la ficha publicada

El botón **Instalar extensión de Chrome** de **Ajustes → Importaciones** abre la
[ficha publicada](https://chromewebstore.google.com/detail/printstash-slice/mokoaldodohoihdpohjjmblceamicpeo).
Las actualizaciones conservan la misma URL. Si alguna vez publicas la extensión como un
elemento nuevo, su ID cambiará: actualiza `CHROME_EXTENSION_URL` en
`frontend/src/lib/browser-extension-setup.ts`, sus pruebas y los enlaces de la documentación.

## Edge y Firefox

`pnpm build:edge` y `pnpm build:firefox` generan los paquetes. Edge Add-ons y
Firefox Add-ons (AMO) tienen su propio panel y revisión; el ZIP de Edge se sube igual
que el de Chrome. El identificador de Firefox sigue siendo
`printstash-model-importer@printstash.local`.
