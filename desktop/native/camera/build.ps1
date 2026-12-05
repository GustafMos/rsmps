# Builds the Windows virtual camera: out/rsmps-camera.exe + out/rsmps-camera.dll (x64 Release). Windows only (needs Visual Studio 2022 or its Build Tools).
#
# The camera is softcam (MIT, https://github.com/tshino/softcam) pinned to one commit, with two changes made here at build time:
# the device name "DirectShow Softcam" becomes "RSMPS Camera" (also the shared-memory names, so we never meet another softcam
# based app) and the filter gets our own fixed CLSID. rsmps-camera.exe (rsmps-camera.cpp) is the command line the app talks to.
#
# The source is fetched by exact commit (git verifies the content against the commit hash). Run: pwsh desktop/native/camera/build.ps1
$ErrorActionPreference = 'Stop'

$SoftcamSha = 'fa38d892bd931b761588f9b7641ba49f006953f0'
$OurClsid = '{25EDEB07-E0D1-47AC-B442-16CF243B4BAF}'
$OurClsidInit = '0x25edeb07, 0xe0d1, 0x47ac, 0xb4, 0x42, 0x16, 0xcf, 0x24, 0x3b, 0x4b, 0xaf);'
$OldClsidInit = '0xaef3b972, 0x5fa5, 0x4647, 0x95, 0x71, 0x35, 0x8e, 0xb4, 0x72, 0xbc, 0x9e);'

$Here = $PSScriptRoot
$Work = Join-Path $Here 'work'
$Src = Join-Path $Work 'softcam'
$Out = Join-Path $Here 'out'

function Run([string]$what, [scriptblock]$cmd) {
  & $cmd
  if ($LASTEXITCODE -ne 0) { throw "$what failed (exit $LASTEXITCODE)" }
}

# Bytes in, bytes out (Latin-1), so line endings and any BOM stay exactly as they are.
$Latin1 = [Text.Encoding]::GetEncoding(28591)
function EditFile([string]$path, [scriptblock]$edit) {
  $text = $Latin1.GetString([IO.File]::ReadAllBytes($path))
  $new = & $edit $text
  [IO.File]::WriteAllBytes($path, $Latin1.GetBytes($new))
}

if (Test-Path $Work) { Remove-Item $Work -Recurse -Force }
if (Test-Path $Out) { Remove-Item $Out -Recurse -Force }
New-Item -ItemType Directory -Path $Src, $Out | Out-Null

# 1. Fetch the pinned commit.
Push-Location $Src
try {
  Run 'git init' { git init -q . }
  Run 'git remote add' { git remote add origin https://github.com/tshino/softcam.git }
  Run 'git fetch' { git fetch -q --depth 1 origin $SoftcamSha }
  Run 'git checkout' { git -c core.autocrlf=false checkout -q FETCH_HEAD }
  $head = (git rev-parse HEAD).Trim()
  if ($head -ne $SoftcamSha) { throw "Fetched $head, expected $SoftcamSha" }
} finally { Pop-Location }

# 2. Our changes: name, CLSID, shared-memory names (all contain the text "DirectShow Softcam"), static C runtime.
$changed = 0
foreach ($f in Get-ChildItem (Join-Path $Src 'src') -Recurse -Include *.cpp, *.h) {
  EditFile $f.FullName {
    param($t)
    if ($t.Contains('DirectShow Softcam')) { $script:changed++ }
    $t = $t.Replace('DirectShow Softcam', 'RSMPS Camera')
    if ($f.Name -eq 'softcam.cpp') {
      if (-not $t.Contains($OldClsidInit)) { throw 'softcam.cpp: the CLSID line was not found; softcam changed?' }
      $t = $t.Replace($OldClsidInit, $OurClsidInit)
      $t = $t.Replace('// {AEF3B972-5FA5-4647-9571-358EB472BC9E}', "// $OurClsid (RSMPS Camera)")
    }
    $t
  }
}
if ($changed -lt 3) { throw "Expected to rename the device in several files, changed $changed" }
$core = [IO.File]::ReadAllText((Join-Path $Src 'src\softcam\softcam.cpp'))
if ($core -notmatch 'L"RSMPS Camera"' -or $core -notmatch '0x25edeb07') { throw 'The name / CLSID patch did not apply' }

# Static C runtime so the camera works on PCs without the Visual C++ redistributable.
EditFile (Join-Path $Src 'src\softcam\softcam.vcxproj') { param($t) $t.Replace('msvcrt.lib;', '') }
$props = @'
<Project>
  <ItemDefinitionGroup Condition="'$(Configuration)'=='Release'">
    <ClCompile><RuntimeLibrary>MultiThreaded</RuntimeLibrary></ClCompile>
  </ItemDefinitionGroup>
</Project>
'@
Set-Content -Path (Join-Path $Src 'Directory.Build.props') -Value $props -Encoding ascii

# 3. Find Visual Studio.
$vswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
if (-not (Test-Path $vswhere)) { throw 'vswhere.exe not found: install Visual Studio 2022 (or Build Tools) with the C++ workload' }
$vsPath = (& $vswhere -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath | Select-Object -First 1)
if (-not $vsPath) { throw 'No Visual Studio with the C++ tools was found' }
$msbuild = Join-Path $vsPath 'MSBuild\Current\Bin\MSBuild.exe'
$vcvars = Join-Path $vsPath 'VC\Auxiliary\Build\vcvars64.bat'
if (-not (Test-Path $msbuild)) { throw "MSBuild not found at $msbuild" }

# 4. Build softcam.dll (only the softcam target and what it references; not the tests).
Push-Location $Src
try {
  Run 'msbuild softcam' { & $msbuild softcam.sln /t:softcam /p:Configuration=Release /p:Platform=x64 /m /nologo /v:minimal }
} finally { Pop-Location }
$dll = Join-Path $Src 'x64\Release\softcam.dll'
if (-not (Test-Path $dll)) { throw "softcam.dll was not produced at $dll" }
Copy-Item $dll (Join-Path $Out 'rsmps-camera.dll')

# 5. Build rsmps-camera.exe (statically linked runtime).
$bat = Join-Path $Work 'cl.bat'
$cpp = Join-Path $Here 'rsmps-camera.cpp'
$exe = Join-Path $Out 'rsmps-camera.exe'
Set-Content -Path $bat -Encoding ascii -Value @(
  '@echo off',
  "call `"$vcvars`" >nul || exit /b 1",
  "cl /nologo /O2 /EHsc /MT /std:c++17 /W3 `"$cpp`" /Fo`"$Work\\`" /Fe`"$exe`" /link /SUBSYSTEM:CONSOLE advapi32.lib || exit /b 1"
)
Run 'cl rsmps-camera.cpp' { cmd /c $bat }
if (-not (Test-Path $exe)) { throw 'rsmps-camera.exe was not produced' }

Remove-Item $Work -Recurse -Force
Get-ChildItem $Out | ForEach-Object { Write-Host ("built {0} ({1} bytes)" -f $_.Name, $_.Length) }
