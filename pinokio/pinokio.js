module.exports = {
  version: "4.0",
  title: "PrintStash Slice",
  description: "Biblioteca de modelos 3D con laminado OrcaSlicer, StepWeave y BrickLayers. Necesita Ubuntu 24.04, o Windows con WSL2, en un equipo x86-64.",
  icon: "icon.png",
  pre: [{
    icon: "icon.png",
    title: "Ubuntu 24.04 (en Windows, con WSL2)",
    description: "En Windows, abre PowerShell, ejecuta \"wsl --install -d Ubuntu-24.04\" y crea tu usuario. En Linux no necesitas nada más.",
    href: "https://learn.microsoft.com/es-es/windows/wsl/install"
  }],
  menu: async (kernel, info) => {
    const busy = [
      ["install.js", "Instalando"],
      ["update.js", "Actualizando"],
      ["uninstall.js", "Desinstalando"],
      ["stop.js", "Deteniendo"]
    ].find(([script]) => info.running(script))
    if (busy) {
      return [{ default: true, icon: "fa-solid fa-spinner", text: busy[1], href: busy[0] }]
    }

    if (info.running("start.js")) {
      const { url } = info.local("start.js") || {}
      const terminal = { icon: "fa-solid fa-terminal", text: url ? "Registro" : "Terminal", href: "start.js" }
      if (!url) return [{ default: true, ...terminal }]
      return [
        { default: true, icon: "fa-solid fa-cube", text: "Abrir PrintStash", href: url },
        { icon: "fa-solid fa-arrow-up-right-from-square", text: "Abrir en el navegador", href: url, popout: true },
        terminal
      ]
    }

    if (!info.exists(".installed")) {
      return [{ default: true, icon: "fa-solid fa-download", text: "Instalar", href: "install.js" }]
    }
    return [
      { default: true, icon: "fa-solid fa-power-off", text: "Iniciar", href: "start.js" },
      { icon: "fa-solid fa-rotate", text: "Actualizar", href: "update.js" },
      { icon: "fa-solid fa-trash", text: "Desinstalar (conserva los datos)", href: "uninstall.js" }
    ]
  }
}
