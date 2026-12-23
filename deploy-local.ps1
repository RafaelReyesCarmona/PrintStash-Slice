# deploy-local.ps1 - Aplica cambios locales en caliente sin reconstruir imágenes Docker
$ErrorActionPreference = "Stop"

Write-Host "1/4 Compilando frontend (Next.js / Vite static export)..." -ForegroundColor Cyan
Push-Location "D:\PrintStash-Slice\frontend"
pnpm build
Pop-Location

Write-Host "2/4 Copiando frontend compilado al contenedor PrintStash..." -ForegroundColor Cyan
docker compose cp "D:\PrintStash-Slice\frontend\dist\." printstash:/usr/share/nginx/html

Write-Host "3/4 Copiando backend (router.py), worker (main.py) y Scripts Post-procesado..." -ForegroundColor Cyan
docker compose cp "D:\PrintStash-Slice\backend\app\modules\slicer\router.py" printstash:/app/app/modules/slicer/router.py
docker compose cp "D:\PrintStash-Slice\orca-worker\main.py" orca-worker:/opt/orca/main.py
docker compose cp "D:\PrintStash-Slice\orca-worker\post_scripts\." orca-worker:/opt/orca/post_scripts


Write-Host "4/4 Reiniciando servicios para cargar cambios en Python y Nginx..." -ForegroundColor Cyan
docker compose restart printstash orca-worker

Write-Host "¡Despliegue local completado!" -ForegroundColor Green
docker compose ps
