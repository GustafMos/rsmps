# Builds the live wallpaper helper: out/rsmps-wallpaper.exe (x64 Release) and runs its self-test. Windows only (needs
# Visual Studio 2022 or its Build Tools). Run: pwsh desktop/native/wallpaper/build.ps1
$ErrorActionPreference = 'Stop'

$Here = $PSScriptRoot
$Work = Join-Path $Here 'work'
$Out = Join-Path $Here 'out'

function Run([string]$what, [scriptblock]$cmd) {
  & $cmd
  if ($LASTEXITCODE -ne 0) { throw "$what failed (exit $LASTEXITCODE)" }
}

if (Test-Path $Work) { Remove-Item $Work -Recurse -Force }
if (Test-Path $Out) { Remove-Item $Out -Recurse -Force }
New-Item -ItemType Directory -Path $Work, $Out | Out-Null

# 1. Find Visual Studio.
$vswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
if (-not (Test-Path $vswhere)) { throw 'vswhere.exe not found: install Visual Studio 2022 (or Build Tools) with the C++ workload' }
$vsPath = (& $vswhere -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath | Select-Object -First 1)
if (-not $vsPath) { throw 'No Visual Studio with the C++ tools was found' }
$vcvars = Join-Path $vsPath 'VC\Auxiliary\Build\vcvars64.bat'

# 2. Build rsmps-wallpaper.exe (statically linked runtime, system libraries only).
$bat = Join-Path $Work 'cl.bat'
$cpp = Join-Path $Here 'rsmps-wallpaper.cpp'
$exe = Join-Path $Out 'rsmps-wallpaper.exe'
Set-Content -Path $bat -Encoding ascii -Value @(
  '@echo off',
  "call `"$vcvars`" >nul || exit /b 1",
  "cl /nologo /O2 /EHsc /MT /std:c++17 /W3 `"$cpp`" /Fo`"$Work\\`" /Fe`"$exe`" /link /SUBSYSTEM:CONSOLE user32.lib gdi32.lib dwmapi.lib shell32.lib || exit /b 1"
)
Run 'cl rsmps-wallpaper.cpp' { cmd /c $bat }
if (-not (Test-Path $exe)) { throw 'rsmps-wallpaper.exe was not produced' }

# 3. Test the pure decisions.
Run 'rsmps-wallpaper.exe self-test' { & $exe self-test }

Remove-Item $Work -Recurse -Force
Get-ChildItem $Out | ForEach-Object { Write-Host ("built {0} ({1} bytes)" -f $_.Name, $_.Length) }
