const path = require("path")

module.exports = {
  daemon: true,
  // Pinokio solo mata su terminal; los contenedores pertenecen a Docker y
  // seguirían en marcha si «Stop» no los detuviera aquí.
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
