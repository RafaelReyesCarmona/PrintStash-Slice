module.exports = {
  run: [{
    method: "shell.run",
    params: {
      message: "node scripts/printstash.mjs stop",
      on: [{ event: "/PRINTSTASH-FALLO: .*/", break: true }]
    }
  }]
}
