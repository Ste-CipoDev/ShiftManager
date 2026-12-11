param(
    [switch]$KeepTemp
)

$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
$webSource = Join-Path $repoRoot "web"
$tempRoot = Join-Path $env:TEMP "shiftmanager-web-verify"

if (-not (Test-Path -LiteralPath $webSource)) {
    Write-Error "Directory web/ non trovata in $webSource"
    exit 1
}

if (Test-Path -LiteralPath $tempRoot) {
    Remove-Item -LiteralPath $tempRoot -Recurse -Force
}

New-Item -ItemType Directory -Path $tempRoot -Force | Out-Null

Write-Host "Copia sorgenti web/ in directory temporanea fuori da OneDrive: $tempRoot"
Get-ChildItem -LiteralPath $webSource -Force | Where-Object {
    $_.Name -notin @("node_modules", "dist", "dist-ssr", ".env", ".env.local")
} | ForEach-Object {
    Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $tempRoot $_.Name) -Recurse -Force
}

Push-Location $tempRoot
try {
    $lockFile = Join-Path $tempRoot "package-lock.json"
    if (Test-Path -LiteralPath $lockFile) {
        Write-Host "Esecuzione npm ci..."
        npm ci
    } else {
        Write-Host "Esecuzione npm install..."
        npm install --no-audit --no-fund
    }
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

    Write-Host "Esecuzione typecheck (tsc --noEmit)..."
    npm run typecheck
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

    Write-Host "Esecuzione unit test (vitest run)..."
    npm run test
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

    Write-Host "Esecuzione build produzione (vite build)..."
    npm run build
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}
finally {
    Pop-Location
    if (-not $KeepTemp -and (Test-Path -LiteralPath $tempRoot)) {
        Remove-Item -LiteralPath $tempRoot -Recurse -Force
    }
}

$hasNodeModules = Test-Path -LiteralPath (Join-Path $webSource "node_modules")
$hasDist = Test-Path -LiteralPath (Join-Path $webSource "dist")

Write-Host "Verifica igiene OneDrive: web/node_modules=$hasNodeModules, web/dist=$hasDist"
if ($hasNodeModules -or $hasDist) {
    Write-Error "Violazione igiene OneDrive: rilevati node_modules o dist in web/"
    exit 1
}

Write-Host "Verifica completa superata con successo."
