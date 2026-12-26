// Ejecuta Docker Compose para el lanzador de Pinokio.
//
// Pinokio no expone el código de salida de un comando, solo el texto del terminal.
// Este programa comprueba los códigos de salida e imprime una única línea
// reconocible, PRINTSTASH-READY o PRINTSTASH-FALLO, que los scripts esperan.
import { spawnSync } from "node:child_process"
import { rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:net"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const LAUNCHER_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const REPO_DIR = resolve(LAUNCHER_DIR, "..")
const INSTALLED_MARKER = resolve(LAUNCHER_DIR, ".installed")

class LauncherError extends Error {}

function setting(name, fallback) {
  return process.env[name]?.trim() || fallback
}

function readSettings() {
  const port = Number(setting("PRINTSTASH_PORT", "3030"))
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new LauncherError(`PRINTSTASH_PORT no es un puerto válido: ${process.env.PRINTSTASH_PORT}`)
  }
  return {
    port,
    bind: setting("PRINTSTASH_BIND", "127.0.0.1"),
    project: setting("PRINTSTASH_PROJECT", "printstash-pinokio"),
  }
}

function docker(args, { settings, capture = false } = {}) {
  const env = { ...process.env }
  if (settings) {
    // docker-compose.yml publica "${PRINTSTASH_HTTP_PORT}:3000"; Compose acepta ahí IP:puerto.
    env.PRINTSTASH_HTTP_PORT = `${settings.bind}:${settings.port}`
  }
  const result = spawnSync("docker", args, {
    cwd: REPO_DIR,
    env,
    encoding: "utf8",
    stdio: capture ? "pipe" : "inherit",
  })
  if (result.error?.code === "ENOENT") {
    throw new LauncherError("Docker no está instalado. Instala Docker Desktop, ábrelo y vuelve a intentarlo.")
  }
  if (result.error) throw result.error
  return result
}

function compose(settings, args, options = {}) {
  return docker(["compose", "-p", settings.project, ...args], { settings, ...options })
}

function requireDocker() {
  const info = docker(["info", "--format", "{{.OSType}}/{{.Architecture}}"], { capture: true })
  const platform = info.stdout.trim()
  if (info.status !== 0 || platform === "/" || platform === "") {
    throw new LauncherError("Docker está instalado pero no responde. Abre Docker Desktop y espera a que arranque.")
  }
  if (platform.startsWith("windows/")) {
    throw new LauncherError("Docker está en modo Windows. Cambia a contenedores Linux en Docker Desktop.")
  }
  if (platform !== "linux/x86_64" && platform !== "linux/amd64") {
    throw new LauncherError(`PrintStash Slice solo funciona en equipos x86-64 (Docker indica ${platform}).`)
  }
  if (docker(["compose", "version"], { capture: true }).status !== 0) {
    throw new LauncherError("Falta el plugin Docker Compose v2.")
  }
}

function portIsFree({ bind, port }) {
  return new Promise((done) => {
    const probe = createServer()
    probe.once("error", (error) => done(error.code !== "EADDRINUSE"))
    probe.listen({ host: bind, port }, () => probe.close(() => done(true)))
  })
}

function pull(settings) {
  // Sin la marca, una descarga interrumpida vuelve a ofrecer «Instalar».
  rmSync(INSTALLED_MARKER, { force: true })
  if (compose(settings, ["pull"]).status !== 0) {
    throw new LauncherError("No se pudieron descargar las imágenes. Revisa la conexión y el espacio en disco.")
  }
  writeFileSync(INSTALLED_MARKER, "")
  console.log("\nPRINTSTASH-READY imágenes descargadas")
}

async function start(settings) {
  const running = compose(settings, ["ps", "-q", "--status", "running", "printstash"], { capture: true })
  if (running.stdout.trim() === "" && !(await portIsFree(settings))) {
    throw new LauncherError(`El puerto ${settings.port} está ocupado. Cambia PRINTSTASH_PORT en «Configure».`)
  }
  if (compose(settings, ["up", "-d", "--wait", "--wait-timeout", "300"]).status !== 0) {
    compose(settings, ["logs", "--tail", "40"])
    compose(settings, ["stop"])
    throw new LauncherError("PrintStash no ha arrancado. Revisa los mensajes anteriores.")
  }
  // «localhost», y no 127.0.0.1: comparte sitio con la interfaz de Pinokio, así
  // que el navegador acepta dentro de su panel las cookies de sesión (SameSite).
  console.log(`\nPRINTSTASH-READY http://localhost:${settings.port}`)
  compose(settings, ["logs", "-f", "--tail", "20"])
}

function stop(settings) {
  if (compose(settings, ["stop"]).status !== 0) {
    throw new LauncherError("No se pudieron detener los contenedores.")
  }
}

function uninstall(settings) {
  // Sin --volumes: la biblioteca del usuario nunca se borra desde el lanzador.
  // Sin --rmi: Docker quitaría las imágenes aunque las use otra instalación.
  if (compose(settings, ["down"]).status !== 0) {
    throw new LauncherError("No se pudieron eliminar los contenedores.")
  }
  rmSync(INSTALLED_MARKER, { force: true })
  console.log(`\nTus datos se conservan en el volumen de Docker ${settings.project}_printstash.`)
  console.log("Para liberar también el espacio de las imágenes: docker image rm ghcr.io/rafaelreyescarmona/printstash-orca ghcr.io/rafaelreyescarmona/orca-worker")
}

const COMMANDS = { pull, start, stop, uninstall }

try {
  const command = COMMANDS[process.argv[2]]
  if (!command) throw new LauncherError(`Uso: printstash.mjs ${Object.keys(COMMANDS).join("|")}`)
  const settings = readSettings()
  requireDocker()
  await command(settings)
} catch (error) {
  console.error(`\nPRINTSTASH-FALLO: ${error instanceof LauncherError ? error.message : error.stack}`)
  process.exitCode = 1
}
