module.exports = {
  run: [{
    method: "shell.run",
    params: {
      message: "node scripts/printstash.mjs uninstall",
      on: [{ event: "/PRINTSTASH-FALLO: .*/", break: true }]
    }
  }]
}
