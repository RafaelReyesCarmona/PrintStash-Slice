module.exports = {
  run: [{
    method: "shell.run",
    params: {
      message: "node scripts/printstash.mjs pull",
      on: [{ event: "/PRINTSTASH-FALLO: .*/", break: true }]
    }
  }]
}
