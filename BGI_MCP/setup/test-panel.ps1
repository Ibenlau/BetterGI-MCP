# Drives the real setup window (off screen) against test-panel-cli.mjs. Called by test.mjs, which prepares a fake package and user folder; by hand, use -Shots for PNGs.
# ASCII only, see panel.ps1. Never touches the real client configs or scheduled tasks.
param([Parameter(Mandatory)][string]$Node, [Parameter(Mandatory)][string]$Dir, [string]$Shots, [string]$ShotLang = 'zh-Hans')
$ErrorActionPreference = 'Stop'
$env:BGI_PANEL_TEST = $Dir
$prefs = Join-Path $Dir 'panel.json'
[IO.File]::WriteAllText($prefs, '{"lang":"ja","game":"hk4e_cn","askedSave":true}')
. (Join-Path $PSScriptRoot 'panel.ps1') -Node $Node -Cli (Join-Path $PSScriptRoot 'test-panel-cli.mjs') -PrefFile $prefs -NoShow

function Wait-Until([string]$What, [scriptblock]$Cond, [int]$Seconds = 25) {
    $sw = [Diagnostics.Stopwatch]::StartNew()
    while (-not (& $Cond)) {
        if ($sw.Elapsed.TotalSeconds -gt $Seconds) { throw "timed out: $What (status: $($ui.Status.Text))" }
        $frame = New-Object Windows.Threading.DispatcherFrame
        $t = New-Object Windows.Threading.DispatcherTimer
        $t.Interval = [TimeSpan]::FromMilliseconds(30); $t.Tag = $frame
        $t.Add_Tick({ $this.Stop(); $this.Tag.Continue = $false })
        $t.Start()
        [Windows.Threading.Dispatcher]::PushFrame($frame)
    }
}
function Wait-Idle([string]$What) { Wait-Until $What { -not $script:busy -and -not $script:jobs.Count } }
function Assert([bool]$Ok, [string]$What) { if (-not $Ok) { throw "failed: $What (title: $($ui.SumTitle.Text); status: $($ui.Status.Text))" } }
function Click($b) { Assert ($null -ne $b -and $b.IsEnabled -and $b.Visibility -eq 'Visible') 'button can be clicked'; $b.RaiseEvent((New-Object Windows.RoutedEventArgs ([Windows.Controls.Primitives.ButtonBase]::ClickEvent))) }
function Get-Part($Panel, [int]$i, [string]$Name) { $Panel.Children[$i].FindName($Name) }
function Click-Menu($Panel, [int]$i, [int]$Item) { (Get-Part $Panel $i 'More').ContextMenu.Items[$Item].RaiseEvent((New-Object Windows.RoutedEventArgs ([Windows.Controls.MenuItem]::ClickEvent))) }
function Click-Answer([int]$i) { Click $ui.AskButtons.Children[$i] }
function Save-Shot([string]$Name) {
    if (-not $Shots) { return }
    [void][IO.Directory]::CreateDirectory($Shots)
    $c = $window.Content; $c.UpdateLayout()
    $w = [int]$c.ActualWidth; $h = [int]$c.ActualHeight
    $v = New-Object Windows.Media.DrawingVisual
    $d = $v.RenderOpen(); $d.DrawRectangle((New-Object Windows.Media.VisualBrush $c), $null, (New-Object Windows.Rect 0, 0, $w, $h)); $d.Close()
    $bmp = New-Object Windows.Media.Imaging.RenderTargetBitmap ([int]($w * 1.5)), ([int]($h * 1.5)), 144, 144, ([Windows.Media.PixelFormats]::Pbgra32)
    $bmp.Render($v)
    $enc = New-Object Windows.Media.Imaging.PngBitmapEncoder
    $enc.Frames.Add([Windows.Media.Imaging.BitmapFrame]::Create($bmp))
    $fs = [IO.File]::Create((Join-Path $Shots "$Name.png")); $enc.Save($fs); $fs.Close()
}

$window.WindowStartupLocation = 'Manual'
$window.Left = -6000; $window.Top = 0
$window.ShowInTaskbar = $false; $window.ShowActivated = $false
$window.Show()
try {
    Wait-Idle 'first load'
    Assert ($script:lang -eq 'ja') 'language saved by the account window is used'
    $ui.LangBox.SelectedIndex = [array]::IndexOf($script:langs, $ShotLang)
    Wait-Idle 'language'
    $p = [IO.File]::ReadAllText($prefs) | ConvertFrom-Json
    Assert ($p.lang -eq $ShotLang -and $p.game -eq 'hk4e_cn' -and $p.askedSave) 'language saved, other fields kept'
    Assert ($ui.Clients.Children.Count -eq 4 -and $ui.SumTitle.Text -eq (T 'sum.off')) 'nothing connected yet'
    Assert ((Get-Part $ui.Clients 2 'Go').Visibility -eq 'Collapsed') 'not installed: no button'
    Save-Shot '1-start'
    Write-Output 'PASS start'

    Click (Get-Part $ui.Clients 0 'Go'); Wait-Idle 'connect'
    Assert ($script:state.clients[0].state -eq 'ok' -and $ui.SumTitle.Text -eq (T 'sum.ok')) 'connected'
    Assert ($ui.Status.Text.StartsWith((T 'done.connected' @{ name = 'Claude Desktop' })) -and $ui.Status.Text.Length -gt 25) 'says what to do next'
    Save-Shot '2-connected'
    Write-Output 'PASS connect'

    Click-Menu $ui.Clients 0 0
    Assert ($ui.Overlay.Visibility -eq 'Visible' -and $script:state.clients[0].state -eq 'ok') 'asks first'
    Click-Answer 1; Wait-Idle 'disconnect'
    Assert ($script:state.clients[0].state -eq 'off' -and $script:state.clients[0].backups -ge 1) 'disconnected, backup kept'
    Click-Menu $ui.Clients 0 0; Wait-Idle 'backups'
    Save-Shot '3-backup'
    Click-Answer ($ui.AskButtons.Children.Count - 1); Wait-Idle 'restore'
    Assert ($script:state.clients[0].state -eq 'ok') 'restored'
    Write-Output 'PASS disconnect and restore'

    [IO.File]::WriteAllText((Join-Path $Dir 'home\.cursor\mcp.json'), '{ not json')
    Click $ui.RecheckBtn; Wait-Idle 'broken'
    Assert ($script:state.clients[1].state -eq 'broken') 'broken config is reported'
    Assert ((Get-Part $ui.Clients 1 'Go').Visibility -eq 'Collapsed') 'broken config: no connect button'
    [IO.File]::WriteAllText((Join-Path $Dir 'home\.cursor\mcp.json'), '{"mcpServers":{"bettergi":{"command":"x","args":[]}}}')
    Click $ui.RecheckBtn; Wait-Idle 'recheck'
    Assert ($script:state.clients[1].state -eq 'other' -and $ui.SumTitle.Text -eq (T 'sum.bad' @{ n = 1 })) 'points somewhere else'
    Save-Shot '4-other'
    Click (Get-Part $ui.Clients 1 'Go'); Wait-Idle 'reconnect'
    Assert ($script:state.clients[1].state -eq 'ok') 'reconnected'
    Write-Output 'PASS broken and moved'

    Click (Get-Part $ui.Accounts 1 'Go'); Save-Shot '5-ai'
    Assert (-not (Test-Path (Join-Path $Dir 'ai-switch.json'))) 'AI switching: asks first'
    Click-Answer 1; Wait-Idle 'ai on'
    Assert ($script:acc.ai -and $script:acc.runner -eq 'on') 'AI switching on, with the runner for the Store version'
    [IO.File]::WriteAllText((Join-Path $Dir 'runner.txt'), 'stale')
    Click $ui.RecheckBtn; Wait-Idle 'stale'
    Assert ((Get-Part $ui.Accounts 1 'Go').Content -eq (T 'fix')) 'moved folder can be fixed'
    Click (Get-Part $ui.Accounts 1 'Go'); Wait-Idle 'fix'
    Click (Get-Part $ui.Accounts 1 'Go'); Click-Answer 1; Wait-Idle 'ai off'
    Assert (-not $script:acc.ai -and $script:acc.runner -eq 'off') 'off removes the runner too'
    Write-Output 'PASS AI switching'

    $file = Join-Path $script:state.root 'User\mcp-access.json'
    Click (Get-Part $ui.Access 0 'Go')
    Assert ($ui.AskBox.BorderThickness.Left -eq 3 -and -not $ui.AskButtons.Children[1].IsEnabled) 'full access: red warning, needs the tick'
    Click-Answer 0
    Assert (-not (Test-Path $file) -and $ui.AskCheck.Visibility -eq 'Collapsed') 'cancel changes nothing'
    Click (Get-Part $ui.Access 0 'Go')
    $ui.AskCheck.IsChecked = $true
    Save-Shot '7-access'
    Click-Answer 1
    Assert ([IO.File]::ReadAllText($file) -eq '{"fullAccess":true}' -and (Get-Part $ui.Access 0 'Info').Text -eq (T 'accessOnNow')) 'full access on'
    Save-Shot '8-access-on'
    Click (Get-Part $ui.Access 0 'Go')
    Assert ([IO.File]::ReadAllText($file) -eq '{"fullAccess":false}') 'one click turns it off'
    Write-Output 'PASS full access'

    foreach ($i in 0..3) { $ui.LangBox.SelectedIndex = $i; Wait-Idle 'language'; Set-Status ''; Save-Shot "6-$($script:langs[$i])" }
    Write-Output 'PASS languages'
} finally { $window.Close() }
