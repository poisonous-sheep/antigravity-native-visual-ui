# PowerShell 5.1+ or pwsh. Keep piped code in a child scope.
# .\install.ps1 -Target auto|all|antigravity|codex|dsh [-Enable | -Disable | -Uninstall]
& {
    param($Caller, [string[]]$Options)
    $ErrorActionPreference = 'Stop'
    $Base = 'https://raw.githubusercontent.com/poisonous-sheep/antigravity-native-visual-ui/main'
    if (-not (Get-Command node -CommandType Application -ErrorAction SilentlyContinue)) {
        throw 'Install Node.js 18+ before running this installer.'
    }
    if ($Caller -is [System.Management.Automation.ExternalScriptInfo] -and $Caller.Name -eq 'install.ps1') {
        $Installer = Join-Path (Split-Path -Parent $Caller.Path) 'scripts/install.mjs'
        if (-not (Test-Path -LiteralPath $Installer -PathType Leaf)) { throw "Missing $Installer" }
        & node $Installer @Options
    } else {
        $Source = Invoke-RestMethod -Uri "$Base/scripts/install.mjs" -UseBasicParsing
        if (-not ($Source -is [string]) -or $Source -notmatch 'Native Visual UI installer') {
            throw 'Unexpected installer response.'
        }
        $Source | & node --input-type=module - @Options
    }
    if ($LASTEXITCODE -ne 0) { throw "Native Visual UI installer failed ($LASTEXITCODE)." }
} $MyInvocation.MyCommand $args
