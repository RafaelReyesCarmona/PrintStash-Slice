const path = require("path")

module.exports = {
  daemon: true,
  // Pinokio mata su terminal sin avisar; «Stop» debe esperar aquí a que la API
  // cierre la base de datos, también dentro de WSL2.
  on: { stop: { uri: path.resolve(__dirname, "stop.js") } },
  run: [{
    method: "shell.run",
    params: {
      message: "node scripts/printstash.mjs start",
      on: [
        { event: "/PRINTSTASH-FALLO: .*/", break: true },
        { event: "/PRINTSTASH-READY (http:\\/\\/localhost:[0-9]+)/", done: true }
      ]
    }
  }, {
    method: "local.set",
    params: { url: "{{input.event[1]}}" }
  }]
}
