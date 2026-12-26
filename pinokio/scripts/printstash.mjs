// Ejecuta los scripts de native/ para el lanzador de Pinokio: directamente en
// Linux y dentro de WSL2 en Windows.
//
// Pinokio no expone el código de salida de un comando, solo el texto del terminal.
// Este programa comprueba los códigos de salida y garantiza una única línea
// reconocible, PRINTSTASH-READY o PRINTSTASH-FALLO, que los scripts esperan.
import { spawnSync } from "node:child_process"
import { rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:net"
import { dirname, resolve } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { fileURLToPath } from "node:url"

const LAUNCHER_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const REPO_DIR = resolve(LAUNCHER_DIR, "..")
const INSTALLED_MARKER = resolve(LAUNCHER_DIR, ".installed")
const WINDOWS = process.platform === "win32"

class LauncherError extends Error {}

function setting(name, fallback = "") {
  return process.env[name]?.trim() || fallback
}

function readSettings() {
  const port = Number(setting("PRINTSTASH_PORT", "3030"))
  // La API y el laminador usan los dos puertos siguientes.
  if (!Number.isInteger(port) || port < 1024 || port > 65533) {
    throw new LauncherError(`PRINTSTASH_PORT debe estar entre 1024 y 65533: ${process.env.PRINTSTASH_PORT}`)
  }
  return {
    port,
    bind: setting("PRINTSTASH_BIND", "127.0.0.1"),
    distro: setting("PRINTSTASH_DISTRO", "Ubuntu-24.04"),
    orca: setting("ORCA_BIN"),
    data: setting("PRINTSTASH_DATA"),
  }
}

function spawn(command, args, options) {
  const result = spawnSync(command, args, { cwd: REPO_DIR, encoding: "utf8", ...options })
  if (result.error && result.error.code !== "ENOENT") throw result.error
  return result
}

// Pinokio dirige XDG_DATA_HOME, UV_* y PATH a sus propias carpetas; con ellas,
// la biblioteca acabaría en su caché, que se puede vaciar.
function linuxEnvironment() {
  const kept = /^(HOME|USER|LOGNAME|LANG|LC_.*|TERM|VAULT_.*|.*_CA_CERTS|CURL_CA_BUNDLE|SSL_CERT_FILE|(https?|no|all)_proxy)$/i
  return {
    ...Object.fromEntries(Object.entries(process.env).filter(([name]) => kept.test(name))),
    PATH: "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
  }
}

function native(settings, script) {
  const command = [
    "env",
    `PRINTSTASH_PORT=${settings.port}`,
    `PRINTSTASH_BIND=${settings.bind}`,
    ...(settings.orca ? [`ORCA_BIN=${settings.orca}`] : []),
    ...(settings.data ? [`PRINTSTASH_DATA=${settings.data}`] : []),
    "bash",
    `native/${script}`,
  ]
  const result = WINDOWS
    ? spawn("wsl.exe", ["-d", settings.distro, "--cd", REPO_DIR, "--exec", ...command], { stdio: "inherit" })
    : spawn(command[0], command.slice(1), { env: linuxEnvironment(), stdio: "inherit" })
  return result.status === 0
}

function requireLinux({ distro }) {
  if (process.platform === "linux") return
  if (!WINDOWS) throw new LauncherError("PrintStash Slice solo funciona en Linux y en Windows con WSL2.")
  const user = spawn("wsl.exe", ["-d", distro, "--exec", "id", "-u"], { stdio: "pipe" })
  if (user.status !== 0) {
    throw new LauncherError(
      `Falta ${distro} en WSL2. Abre PowerShell, ejecuta "wsl --install -d ${distro}", reinicia si lo pide y crea tu usuario.`,
    )
  }
  if (user.stdout.trim() === "0") {
    throw new LauncherError(`${distro} no tiene un usuario normal. Ábrelo desde el menú Inicio y crea tu usuario.`)
  }
}

function portIsFree({ bind, port }) {
  return new Promise((done) => {
    const probe = createServer()
    probe.once("error", (error) => done(error.code !== "EADDRINUSE"))
    probe.listen({ host: bind, port }, () => probe.close(() => done(true)))
  })
}

async function requireFreePort(settings) {
  // También en Windows: si otro programa tiene ahí el puerto, WSL2 no puede
  // publicarlo. Tarda un momento en soltarlo después de una parada.
  for (let attempt = 0; attempt < 10; attempt += 1) {
    if (await portIsFree(settings)) return
    await sleep(500)
  }
  throw new LauncherError(`El puerto ${settings.port} está ocupado. Cambia PRINTSTASH_PORT en «Configure».`)
}

function install(settings) {
  // Sin la marca, una instalación interrumpida vuelve a ofrecer «Instalar».
  rmSync(INSTALLED_MARKER, { force: true })
  if (!native(settings, "install.sh")) {
    throw new LauncherError("La instalación no ha terminado. Revisa los mensajes anteriores.")
  }
  writeFileSync(INSTALLED_MARKER, "")
  console.log("\nPRINTSTASH-READY instalado")
}

async function start(settings) {
  // Si Pinokio se cerró sin «Stop», la sesión anterior puede seguir en marcha.
  stop(settings)
  await requireFreePort(settings)
  // start.sh queda en primer plano e imprime PRINTSTASH-READY con la dirección.
  if (!native(settings, "start.sh")) {
    throw new LauncherError("PrintStash se ha detenido. Revisa los mensajes anteriores.")
  }
}

function stop(settings) {
  if (!native(settings, "stop.sh")) throw new LauncherError("No se pudo detener PrintStash.")
}

function uninstall(settings) {
  if (!native(settings, "uninstall.sh")) throw new LauncherError("No se pudo desinstalar PrintStash.")
  rmSync(INSTALLED_MARKER, { force: true })
}

const COMMANDS = { install, start, stop, uninstall }

try {
  const command = COMMANDS[process.argv[2]]
  if (!command) throw new LauncherError(`Uso: printstash.mjs ${Object.keys(COMMANDS).join("|")}`)
  const settings = readSettings()
  requireLinux(settings)
  await command(settings)
} catch (error) {
  console.error(`\nPRINTSTASH-FALLO: ${error instanceof LauncherError ? error.message : error.stack}`)
  process.exitCode = 1
}
