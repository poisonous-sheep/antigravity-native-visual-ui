# Run in a fresh Windows PowerShell STA process, from any working directory.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName PresentationCore, PresentationFramework, WindowsBase
$exe = Join-Path $PSScriptRoot 'dist\NativeVisualUI.exe'
$asm = [Reflection.Assembly]::LoadFile($exe)
$type = $asm.GetType('Manager', $true)
$temp = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\')
$id = 'NVU-UI-' + [Guid]::NewGuid().ToString('N')
$root = Join-Path $temp $id
if (Test-Path -LiteralPath $root) { throw 'Test directory already exists' }
[IO.Directory]::CreateDirectory($root) | Out-Null
function Wait-ForUi {
    $timer = [Diagnostics.Stopwatch]::StartNew()
    do {
        [Windows.Threading.Dispatcher]::CurrentDispatcher.Invoke([Action]{},[Windows.Threading.DispatcherPriority]::ApplicationIdle)
        if ($timer.Elapsed.TotalSeconds -gt 20) { throw 'Operation timeout' }
        Start-Sleep -Milliseconds 15
    } until ($clients.IsEnabled)
    $window.UpdateLayout()
}
function Invoke-UiButton([Windows.Controls.Primitives.ButtonBase]$button) {
    if (!$button.IsEnabled) { throw ("Disabled button: " + $button.Name) }
    $method = $button.GetType().GetMethod('OnClick', [Reflection.BindingFlags]'NonPublic,Instance')
    $method.Invoke($button, @())
    Wait-ForUi
}
function Find-Switch($element) {
    if ($element -is [Windows.Controls.CheckBox]) { return $element }
    $tree = [Windows.Media.VisualTreeHelper]
    for ($i=0; $i -lt $tree::GetChildrenCount($element); $i++) {
        $child = Find-Switch ($tree::GetChild($element, $i))
        if ($null -ne $child) { return $child }
    }
}
try {
    $env:USERPROFILE = $env:HOME = $root
    $env:DSH_HOME = Join-Path $root '.dsh'
    $env:CODEX_HOME = Join-Path $root '.codex'
    $env:NVU_DSH_PROFILE = 'desktop'
    $env:NODE_OPTIONS = ''
    $profileDir = Join-Path $env:DSH_HOME 'profiles\desktop'
    [IO.Directory]::CreateDirectory($profileDir) | Out-Null
    [IO.File]::WriteAllText((Join-Path $profileDir 'package.json'), '{"dsh":{"profile":{"bundles":["@deepseek-ai/dsh-web-app"]}}}')
    if ((& node -p "require('os').homedir()") -ne $root) { throw 'Isolation failed' }
    $manager = [Activator]::CreateInstance($type,$true)
    $window = $type.GetField('Window','NonPublic,Instance').GetValue($manager)
    $window.ShowInTaskbar = $false
    $window.ShowActivated = $false
    $window.WindowStartupLocation = 'Manual'
    $window.Left = -20000
    $window.Top = -20000
    [Threading.SynchronizationContext]::SetSynchronizationContext((New-Object Windows.Threading.DispatcherSynchronizationContext))
    $window.Show()
    $clients = $window.FindName('Clients')
    Wait-ForUi
    if ($clients.Items.Count -ne 3) { throw 'Missing client rows' }
    $oldBrush = $window.Background
    Invoke-UiButton ($window.FindName('Theme'))
    if ($oldBrush -eq $window.Background) { throw 'Theme failed' }

    # Enable all 3, then disable Codex (index 1).
    foreach ($i in 0,1,2,1) {
        $box = Find-Switch $clients.ItemContainerGenerator.ContainerFromIndex($i)
        $previous = $box.IsChecked
        Invoke-UiButton $box
        if ($clients.Items[$i].Enabled -eq $previous) { throw $window.FindName('Log').Text }
    }
    Invoke-UiButton ($window.FindName('Update'))
    Invoke-UiButton ($window.FindName('Refresh'))
    if ($window.FindName('Count').Text -notlike '2 / 3*') { throw ('Status mismatch: ' + $window.FindName('Count').Text) }
    if ($clients.Items[1].State -ne 'Disabled' -or $clients.Items[1].Status -ne '已停用') {
        throw ('Disabled state lost after batch update: ' + $clients.Items[1].State)
    }

    # Verify History and Back.
    Invoke-UiButton ($window.FindName('Details'))
    if (!$window.FindName('History').IsVisible -or $window.FindName('Log').Text -notmatch 'codex: disable') {
        throw 'History failed'
    }
    Invoke-UiButton ($window.FindName('Details'))
    if (!$window.FindName('Home').IsVisible) { throw 'Back failed' }

    # C1 / NeedsRepair + One-Click Repair test: re-enable Codex, delete SKILL.md, refresh, assert NeedsRepair, click Repair.
    $codexBox = Find-Switch $clients.ItemContainerGenerator.ContainerFromIndex(1)
    Invoke-UiButton $codexBox
    if ($clients.Items[1].State -ne 'Enabled') { throw 'Codex re-enable failed' }
    Remove-Item -LiteralPath (Join-Path $env:CODEX_HOME 'skills\native-visual-ui\SKILL.md') -Force
    Invoke-UiButton ($window.FindName('Refresh'))
    if ($clients.Items[1].State -ne 'NeedsRepair' -or $clients.Items[1].Status -ne '需要修复' -or $clients.Items[1].Enabled) {
        throw ('Expected Codex NeedsRepair, got: ' + $clients.Items[1].State + ' / ' + $clients.Items[1].Status)
    }
    if ($window.FindName('Count').Text -notlike '2 / 3*') { throw ('NeedsRepair should not count as enabled: ' + $window.FindName('Count').Text) }
    Invoke-UiButton ($window.FindName('Repair'))
    if ($clients.Items[1].State -ne 'Enabled' -or $clients.Items[1].Status -ne '已启用') {
        throw ('One-click repair did not restore Codex: ' + $clients.Items[1].State + ' ' + $window.FindName('Log').Text)
    }

    # Verify Diagnose writes structured Chinese diagnostic report.
    Invoke-UiButton ($window.FindName('Diagnose'))
    if ($window.FindName('Log').Text -notmatch '三端真实文件与配置诊断报告') {
        throw 'Diagnose output missing from log'
    }

    # Verify ReadError state when receipt JSON is corrupted.
    $agReceipt = Join-Path $root '.gemini\config\plugins\native-visual-ui\.native-visual-ui.json'
    $savedAg = [IO.File]::ReadAllText($agReceipt)
    [IO.File]::WriteAllText($agReceipt, '{broken json')
    Invoke-UiButton ($window.FindName('Refresh'))
    if ($clients.Items[0].State -ne 'ReadError' -or $clients.Items[0].Status -ne '读取异常' -or $clients.Items[0].CanChange) {
        throw ('Expected Antigravity ReadError, got: ' + $clients.Items[0].State)
    }
    [IO.File]::WriteAllText($agReceipt, $savedAg)
    Invoke-UiButton ($window.FindName('Refresh'))
    if ($clients.Items[0].State -ne 'Enabled') { throw 'Antigravity did not recover after receipt restored' }

    # Verify dsh RulesOnly state (fresh dsh without profile): not counted as enabled, still removable.
    $installerType = $asm.GetType('Installer', $true)
    $runMethod = $installerType.GetMethod('RunStructured', [Reflection.BindingFlags]'NonPublic,Static')
    $runMethod.Invoke($null, [object[]]@([string]'dsh', [string]'--uninstall', [string]$root)) | Out-Null
    Remove-Item -LiteralPath $profileDir -Recurse -Force
    $runMethod.Invoke($null, [object[]]@([string]'dsh', [string]'', [string]$root)) | Out-Null
    Invoke-UiButton ($window.FindName('Refresh'))
    if ($clients.Items[2].State -ne 'RulesOnly' -or $clients.Items[2].Status -ne '仅规则' -or $clients.Items[2].Enabled -or !$clients.Items[2].CanRemove) {
        throw ('Expected dsh RulesOnly (removable, not enabled), got: ' + $clients.Items[2].State + ' / ' + $clients.Items[2].Status)
    }
    if ($window.FindName('Count').Text -notlike '2 / 3*') { throw ('RulesOnly should not count as enabled: ' + $window.FindName('Count').Text) }

    Write-Output 'PASS WPF layout, theme, all 6 states, switches, update, refresh, diagnose, repair, history and back'
} finally {
    if ($window) { $window.Close() }
    $actual = (Resolve-Path -LiteralPath $root).Path
    if ($actual -eq $root -and [IO.Path]::GetDirectoryName($actual) -eq $temp -and
        [IO.Path]::GetFileName($actual) -eq $id -and
        !(Get-ChildItem -LiteralPath $actual -Recurse -Force -Attributes ReparsePoint)) {
        Remove-Item -LiteralPath $actual -Recurse -Force
    }
}
