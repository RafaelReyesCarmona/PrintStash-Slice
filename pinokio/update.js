module.exports = {
  run: [{
    method: "shell.run",
    params: {
      path: "..",
      message: "git pull --ff-only",
      on: [{ event: "/fatal: .*/", break: true }]
    }
  }, {
    method: "shell.run",
    params: {
      message: "node scripts/printstash.mjs install",
      // Para poder escribir la contraseña de sudo en el terminal.
      input: true,
      on: [
        { event: "/PRINTSTASH-FALLO: .*/", break: true },
        // Con input, Pinokio no da el paso por terminado cuando acaba el comando.
        { event: "/PRINTSTASH-READY instalado/", done: true }
      ]
    }
  }]
}
