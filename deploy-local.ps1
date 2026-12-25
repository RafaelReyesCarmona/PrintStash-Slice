# deploy-local.ps1 - Aplica cambios locales en caliente sin reconstruir imagenes Docker.
# Uso:
#   .\deploy-local.ps1                 # compila el frontend y copia los archivos modificados
#   .\deploy-local.ps1 -SkipBuild      # reutiliza frontend\dist sin recompilar
#   .\deploy-local.ps1 -FullBackend    # copia toda la carpeta backend\app (si no sabes que cambio)
#   .\deploy-local.ps1 -PostScripts    # SOLO orca-worker\post_scripts (StepWeave/BrickLayers), sin reiniciar
#   .\deploy-local.ps1 -OnlyOrcaWorker # SOLO orca-worker (main.py + post_scripts) y reinicia orca-worker
param(
    [string]$Root = "D:\PrintStash-Slice",
    [switch]$SkipBuild,
    [switch]$FullBackend,
    [switch]$PostScripts,
    [switch]$OnlyOrcaWorker
)
$ErrorActionPreference = "Stop"

# Con $ErrorActionPreference = "Stop" PowerShell NO detiene el script si un programa
# externo (pnpm, docker) falla; esta funcion lo comprueba.
function Invoke-Step {
    param([string]$Description, [scriptblock]$Command)
    & $Command
    if ($LASTEXITCODE -ne 0) { throw "Fallo: $Description (codigo $LASTEXITCODE)" }
}

# Copia los scripts de post-proceso (StepWeave + BrickLayers) al contenedor orca-worker.
# El worker ejecuta cada script como un proceso nuevo en cada laminado, asi que una
# version actualizada se usa en el siguiente laminado sin reiniciar nada.
function Copy-PostScripts {
    $source = "$Root\orca-worker\post_scripts"
    if (-not (Test-Path $source)) { throw "No existe $source" }
    Invoke-Step "copiar post_scripts" { docker compose cp "$source\." orca-worker:/opt/orca/post_scripts }
    Invoke-Step "dar permisos a los scripts" { docker compose exec -T orca-worker sh -c "chmod +x /opt/orca/post_scripts/*.py" }
    Write-Host "Scripts en el contenedor:" -ForegroundColor Cyan
    docker compose exec -T orca-worker ls -l /opt/orca/post_scripts
}

Set-Location $Root

# ---------------------------------------------------------------- solo orca-worker
if ($PostScripts -or $OnlyOrcaWorker) {
    if ($PostScripts) {
        Write-Host "Actualizando solo los scripts de post-proceso en orca-worker..." -ForegroundColor Cyan
        Copy-PostScripts
        Write-Host "Listo. Se usaran en el proximo laminado (no hace falta reiniciar)." -ForegroundColor Green
    } else {
        Write-Host "Actualizando orca-worker (main.py + post_scripts)..." -ForegroundColor Cyan
        Invoke-Step "copiar main.py" { docker compose cp "$Root\orca-worker\main.py" orca-worker:/opt/orca/main.py }
        Copy-PostScripts
        Invoke-Step "reiniciar orca-worker" { docker compose restart orca-worker }
        Write-Host "Listo. orca-worker reiniciado (cancela cualquier laminado en curso)." -ForegroundColor Green
    }
    docker compose ps orca-worker
    return
}

# ---------------------------------------------------------------- 1/5 frontend
if ($SkipBuild) {
    Write-Host "1/5 Omitiendo compilacion del frontend (-SkipBuild)." -ForegroundColor Yellow
} else {
    Write-Host "1/5 Compilando frontend (typecheck + Vite)..." -ForegroundColor Cyan
    Push-Location "$Root\frontend"
    try {
        if (-not (Test-Path "node_modules")) { Invoke-Step "pnpm install" { pnpm install --frozen-lockfile } }
        Invoke-Step "pnpm build" { pnpm build }
    } finally { Pop-Location }
}

Write-Host "2/5 Copiando frontend compilado al contenedor printstash..." -ForegroundColor Cyan
Invoke-Step "copiar frontend" { docker compose cp "$Root\frontend\dist\." printstash:/usr/share/nginx/html }

# ---------------------------------------------------------------- 3/5 backend
Write-Host "3/5 Copiando backend (Python) al contenedor printstash..." -ForegroundColor Cyan
if ($FullBackend) {
    Invoke-Step "copiar backend\app" { docker compose cp "$Root\backend\app\." printstash:/app/app }
} else {
    $backendFiles = @(
        "app\main.py",                                  # barrido periodico de laminados sin adjuntar
        "app\modules\slicer\router.py",                 # laminado OrcaSlicer Web
        "app\modules\slicer\staging.py",                # caducidad y limites del laminado
        "app\modules\backups\backup\adoption.py",       # adopcion de copias con ledger de telemetria
        "app\modules\administration\release_check.py",  # Acerca de: comprobacion de versiones del fork
        "app\bootstrap\mcp.py",                         # enlaces de la guia MCP al fork
        "app\bootstrap\mcp_prompts.py"
    )
    foreach ($file in $backendFiles) {
        $source = Join-Path "$Root\backend" $file
        if (-not (Test-Path $source)) { throw "No existe $source" }
        $target = "/app/" + ($file -replace "\\", "/")
        Invoke-Step "copiar $file" { docker compose cp $source "printstash:$target" }
    }
}

# ---------------------------------------------------------------- 4/5 orca-worker
Write-Host "4/5 Copiando orca-worker (main.py) y scripts de post-proceso..." -ForegroundColor Cyan
Invoke-Step "copiar main.py" { docker compose cp "$Root\orca-worker\main.py" orca-worker:/opt/orca/main.py }
Copy-PostScripts

# ---------------------------------------------------------------- 5/5 reinicio
Write-Host "5/5 Reiniciando servicios para cargar Python y Nginx..." -ForegroundColor Cyan
Invoke-Step "reiniciar servicios" { docker compose restart printstash orca-worker }

Write-Host "Despliegue local completado." -ForegroundColor Green
Write-Host "Abre http://localhost:3000 y fuerza la recarga (Ctrl+F5): el service worker puede servir la version anterior." -ForegroundColor Yellow
docker compose ps
