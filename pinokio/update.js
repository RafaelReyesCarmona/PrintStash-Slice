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
      message: "node scripts/printstash.mjs pull",
      on: [{ event: "/PRINTSTASH-FALLO: .*/", break: true }]
    }
  }]
}
