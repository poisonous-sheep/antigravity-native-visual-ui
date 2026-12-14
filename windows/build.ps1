# Run from any directory with Windows PowerShell 5.1+ or pwsh.
param([switch]$SmokeTest)

$ErrorActionPreference = 'Stop'
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe'
if (-not (Test-Path -LiteralPath $compiler)) { throw 'Install .NET Framework 4.8 with csc.exe.' }

Push-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
try {
    # Keep resource names relative to the repo, including for checkouts in paths with spaces.
    $query = "import {filesFor} from './scripts/install.mjs'; for(const host of process.argv.slice(2)) for(const f of filesFor(host)) console.log(f)"
    $runtime = & node --input-type=module -e $query windows/build.ps1 antigravity codex dsh
    if ($LASTEXITCODE -ne 0 -or -not $runtime) { throw 'Cannot enumerate runtime files with Node.js 18+.' }
    $files = @('scripts/install.mjs', 'LICENSE') + $runtime
    $resources = foreach ($file in $files) {
        if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { throw "Missing runtime resource: $file" }
        $source = $file.Replace('/', '\')
        "/resource:$source,$file"
    }
    $dist = Join-Path $PSScriptRoot 'dist'
    [IO.Directory]::CreateDirectory($dist) | Out-Null
    $exe = Join-Path $dist 'NativeVisualUI.exe'
    & $compiler /nologo /target:winexe /optimize+ /warnaserror+ /codepage:65001 /platform:anycpu `
        /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /reference:System.Web.Extensions.dll `
        /win32manifest:windows\app.manifest "/out:$exe" @resources 'windows\Installer.cs'
    if ($LASTEXITCODE -ne 0) { throw "Compiler failed ($LASTEXITCODE)." }
    Write-Output "Built $exe"
    if ($SmokeTest) {
        # Piping waits for a WinExe and keeps its diagnostics visible in PowerShell.
        & $exe --smoke-test | Out-Host
        if ($LASTEXITCODE -ne 0) { throw "Embedded installer smoke test failed ($LASTEXITCODE)." }
        Write-Output 'PASS isolated install, update and removal for all three clients'
    }
} finally {
    Pop-Location
}
