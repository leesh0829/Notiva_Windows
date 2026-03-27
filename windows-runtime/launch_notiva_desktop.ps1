$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$AppsWeb = Join-Path (Split-Path $Root -Parent) "apps-web"
$BackendLauncher = Join-Path $Root "backend_launcher.py"
$PythonExe = Join-Path $Root ".venv\Scripts\python.exe"

$env:PATH = "C:\Users\adelie\.cargo\bin;C:\Program Files\Eclipse Adoptium\jdk-17.0.16.8-hotspot\bin;$env:PATH"

if (-not (Test-Path $PythonExe)) {
  throw "Embedded backend venv python not found: $PythonExe"
}

Write-Host "[Notiva] starting embedded backend..."
Start-Process -FilePath $PythonExe -ArgumentList $BackendLauncher -WorkingDirectory $Root

Write-Host "[Notiva] starting desktop shell..."
Push-Location $AppsWeb
try {
  npm run tauri:dev
}
finally {
  Pop-Location
}
