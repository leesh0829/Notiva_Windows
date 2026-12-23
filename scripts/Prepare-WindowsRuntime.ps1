[CmdletBinding()]
param()
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path $PSScriptRoot -Parent
$stage = Join-Path $repoRoot '.build/windows-runtime'
$pythonVersion = (& python -c "import sys; print(f'{sys.version_info.major}.{sys.version_info.minor}')").Trim()
if ($pythonVersion -ne '3.12') { throw 'Native build requires Python 3.12 on Windows (CI config supplies it)' }
if (Test-Path $stage) { Remove-Item $stage -Recurse -Force }
$bin = Join-Path $stage '.venv/Scripts'
$packages = Join-Path $stage '.venv/Lib/site-packages'
New-Item $bin,$packages -ItemType Directory -Force | Out-Null
$archive = Join-Path $env:TEMP 'notiva-python-3.12.10-embed-amd64.zip'
Invoke-WebRequest 'https://www.python.org/ftp/python/3.12.10/python-3.12.10-embed-amd64.zip' -OutFile $archive
Expand-Archive $archive $bin -Force
@('python312.zip', '.', '..\Lib\site-packages', 'import site') | Set-Content (Join-Path $bin 'python312._pth') -Encoding ascii
& python -m pip install --disable-pip-version-check --target $packages -r (Join-Path $repoRoot 'backend/requirements.txt')
if ($LASTEXITCODE -ne 0) { throw 'Windows backend dependency packaging failed' }
& (Join-Path $bin 'python.exe') -c 'import fastapi,sqlalchemy,pydantic_settings,uvicorn; print("portable-backend-deps-ok")'
if ($LASTEXITCODE -ne 0) { throw 'Portable Python verification failed' }
# Only tracked source enters the installer. Never copy .env, DB, settings, caches or the local venv.
$tracked = & git -C $repoRoot ls-files backend windows-runtime/backend_launcher.py windows-runtime/backend.runtime.json
foreach ($relative in $tracked) {
    if ($relative -match '(^|/)(\.env(?:\..*)?|runtime-data|__pycache__)(/|$)' -or $relative -match '\.(db|sqlite|pyc)$') { continue }
    $destination = if ($relative.StartsWith('backend/')) { $relative } else { $relative.Substring('windows-runtime/'.Length) }
    $target = Join-Path $stage $destination
    New-Item (Split-Path $target -Parent) -ItemType Directory -Force | Out-Null
    Copy-Item (Join-Path $repoRoot $relative) $target -Force
}
# Keep all existing installed settings/data in LocalAppData. The bundled defaults contain no user credential.
$configPath = Join-Path $stage 'backend.runtime.json'
$config = Get-Content $configPath -Raw | ConvertFrom-Json
foreach ($property in $config.PSObject.Properties) { if ($property.Name -match '(api_key|password|secret)') { $property.Value = '' } }
[IO.File]::WriteAllText($configPath, ($config | ConvertTo-Json -Depth 20), [Text.UTF8Encoding]::new($false))
Write-Host 'Clean portable Windows runtime prepared'
