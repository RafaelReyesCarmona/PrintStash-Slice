module.exports = {
  version: "4.0",
  title: "PrintStash Slice",
  description: "Biblioteca de modelos 3D con laminado OrcaSlicer, StepWeave y BrickLayers. Necesita Docker y un equipo x86-64.",
  icon: "icon.png",
  pre: [{
    icon: "icon.png",
    title: "Docker Desktop",
    description: "PrintStash Slice se ejecuta en contenedores. Instala Docker Desktop (o Docker Engine con Compose en Linux) y déjalo abierto.",
    href: "https://docs.docker.com/get-started/get-docker/"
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
