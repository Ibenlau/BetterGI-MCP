# Drives the real setup window (off screen) against test-panel-cli.mjs. Called by test.mjs, which prepares a fake package and user folder; by hand, use -Shots for PNGs.
# ASCII only, see panel.ps1. Never touches the real client configs or scheduled tasks.
param([Parameter(Mandatory)][string]$Node, [Parameter(Mandatory)][string]$Dir, [string]$Shots, [string]$ShotLang = 'zh-Hans')
$ErrorActionPreference = 'Stop'
$env:BGI_PANEL_TEST = $Dir
$prefs = Join-Path $Dir 'panel.json'
[IO.File]::WriteAllText($prefs, '{"lang":"en"}')
. (Join-Path $PSScriptRoot 'panel.ps1') -Node $Node -Cli (Join-Path $PSScriptRoot 'test-panel-cli.mjs') -PrefFile $prefs -NoShow
# Not the real clipboard, and never really open the import link
$script:clip = ''; $script:opened = ''; $script:openFails = $false
function Set-Clip([string]$Text) { $script:clip = $Text }
function Open-Link([string]$Link) { if ($script:openFails) { throw 'cannot open' }; $script:opened = $Link }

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
    $r = New-Object Windows.Rect 0, 0, $w, $h
    $d = $v.RenderOpen(); $d.DrawRectangle($window.Background, $null, $r); $d.DrawRectangle((New-Object Windows.Media.VisualBrush $c), $null, $r); $d.Close()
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
    Assert ($script:lang -eq 'en') 'saved language is used'
    Assert ((@('zh-TW', 'zh-CN', 'ja-JP') | ForEach-Object { Get-DefaultLang $_ }) -join ' ' -eq 'zh-Hans zh-Hans en') 'Chinese systems get Chinese, others English'
    $ui.LangBox.SelectedIndex = [array]::IndexOf($script:langs, $ShotLang)
    Wait-Idle 'language'
    $p = [IO.File]::ReadAllText($prefs) | ConvertFrom-Json
    Assert ($p.lang -eq $ShotLang) 'language saved'
    Assert ($ui.Clients.Children.Count -eq 11 -and $ui.SumTitle.Text -eq (T 'sum.off')) 'nothing connected yet'
    Assert ((Get-Part $ui.Clients 6 'Go').Visibility -eq 'Collapsed') 'not installed: no button'
    Save-Shot '1-start'
    Write-Output 'PASS start'

    Click (Get-Part $ui.Clients 4 'Go'); Wait-Idle 'connect'
    Assert ($script:state.clients[4].state -eq 'ok' -and $ui.SumTitle.Text -eq (T 'sum.ok')) 'connected'
    Assert ($ui.Status.Text.StartsWith((T 'done.connected' @{ name = 'Claude Desktop' })) -and $ui.Status.Text.Length -gt 25) 'says what to do next'
    Save-Shot '2-connected'
    Write-Output 'PASS connect'

    Click-Menu $ui.Clients 4 0
    Assert ($ui.Overlay.Visibility -eq 'Visible' -and $script:state.clients[4].state -eq 'ok') 'asks first'
    Click-Answer 1; Wait-Idle 'disconnect'
    Assert ($script:state.clients[4].state -eq 'off' -and $script:state.clients[4].backups -ge 1) 'disconnected, backup kept'
    Click-Menu $ui.Clients 4 0; Wait-Idle 'backups'
    Save-Shot '3-backup'
    Click-Answer ($ui.AskButtons.Children.Count - 1); Wait-Idle 'restore'
    Assert ($script:state.clients[4].state -eq 'ok') 'restored'
    Write-Output 'PASS disconnect and restore'

    [IO.File]::WriteAllText((Join-Path $Dir 'home\.cursor\mcp.json'), '{ not json')
    Click $ui.RecheckBtn; Wait-Idle 'broken'
    Assert ($script:state.clients[5].state -eq 'broken') 'broken config is reported'
    Assert ((Get-Part $ui.Clients 5 'Go').Visibility -eq 'Collapsed') 'broken config: no connect button'
    [IO.File]::WriteAllText((Join-Path $Dir 'home\.cursor\mcp.json'), '{"mcpServers":{"bettergi":{"command":"x","args":[]}}}')
    Click $ui.RecheckBtn; Wait-Idle 'recheck'
    Assert ($script:state.clients[5].state -eq 'other' -and $ui.SumTitle.Text -eq (T 'sum.bad' @{ n = 1 })) 'points somewhere else'
    Save-Shot '4-other'
    Click (Get-Part $ui.Clients 5 'Go'); Wait-Idle 'reconnect'
    Assert ($script:state.clients[5].state -eq 'ok') 'reconnected'
    Write-Output 'PASS broken and moved'

    $kilo = Join-Path $Dir 'home\.config\kilo\kilo.jsonc'
    $store = Join-Path $Dir 'home\AppData\Roaming\5ire\Stories\legacy-data-migrator.store'
    foreach ($f in $kilo, $store) { [void][IO.Directory]::CreateDirectory((Split-Path -Parent $f)) }
    $text = "{`n  // mine`n  `"mcp`": {}`n}`n"
    [IO.File]::WriteAllText($kilo, $text)
    [IO.File]::WriteAllText($store, -join ([Text.Encoding]::ASCII.GetBytes('serversConfig') | ForEach-Object { $_.ToString('x2') }))
    Click $ui.RecheckBtn; Wait-Idle 'by hand'
    Assert ($script:state.clients[7].state -eq 'comments' -and $script:state.clients[8].state -eq 'moved') 'comments in kilo.jsonc, and a 5ire that no longer reads its file'
    Assert ((Get-Part $ui.Clients 8 'Dot').Visibility -eq 'Collapsed') '5ire: no state to show'
    Save-Shot '10-by-hand'
    Click (Get-Part $ui.Clients 7 'Go'); Wait-Idle 'kilo copy'
    Assert (($script:clip | ConvertFrom-Json).mcp.bettergi.type -eq 'local' -and $ui.Status.Text -eq (T 'done.copied.comments' @{ file = $kilo })) 'Kilo Code: entry copied, says where to paste'
    Assert ([IO.File]::ReadAllText($kilo) -ceq $text) 'Kilo Code: a file with comments is not touched'
    Click (Get-Part $ui.Clients 8 'Go'); Wait-Idle '5ire copy'
    Assert ($script:clip.StartsWith('"') -and $script:clip.Contains('" "--bgi-root" "') -and $ui.Status.Text -eq (T 'done.copied.moved')) '5ire: command copied, says where to paste'
    Save-Shot '11-5ire-copied'
    [IO.File]::WriteAllText($kilo, '{}')
    Click $ui.RecheckBtn; Wait-Idle 'kilo without comments'
    Click (Get-Part $ui.Clients 7 'Go'); Wait-Idle 'kilo connect'
    Assert ($script:state.clients[7].state -eq 'ok') 'Kilo Code: connected'
    Write-Output 'PASS Kilo Code and 5ire'

    Click (Get-Part $ui.Clients 9 'Go')
    Assert ($ui.Overlay.Visibility -eq 'Visible' -and $ui.AskText.Text -eq (T 'cherryText') -and -not $script:opened) 'Cherry Studio: tips first'
    Save-Shot '8-cherry'
    Click-Answer 2; Wait-Idle 'cherry missing'
    Assert (-not $script:opened -and $ui.Status.Text -eq (T 'cherryMissing')) 'Cherry Studio is not installed: says so, opens nothing'
    Click-Menu $ui.Clients 9 0; Wait-Idle 'cherry copy'
    Assert ($script:clip.StartsWith('cherrystudio://mcp/install?servers=') -and $ui.Status.Text -eq (T 'done.cherryCopied')) 'import link copied from the menu'
    [IO.File]::WriteAllText((Join-Path $Dir 'cherry.txt'), '')
    Click (Get-Part $ui.Clients 9 'Go'); Click-Answer 2; Wait-Idle 'cherry open'
    Assert ($script:opened -ceq $script:clip -and $ui.Status.Text -eq (T 'done.cherryOpened')) 'import link opened'
    Save-Shot '9-cherry-opened'
    $script:openFails = $true; $script:clip = ''
    Click (Get-Part $ui.Clients 9 'Go'); Click-Answer 2; Wait-Idle 'cherry fails'
    Assert ($ui.Status.Text -eq (T 'cherryFailed')) 'link cannot be opened: says what to do'
    Click (Get-Part $ui.Clients 9 'Go'); Click-Answer 1; Wait-Idle 'cherry copy from the question'
    Assert ($script:clip -ceq $script:opened) 'import link copied from the question'
    Write-Output 'PASS Cherry Studio'

    Assert ($script:access -eq 'closed' -and (Get-Part $ui.Access 0 'Go').Visibility -eq 'Collapsed') 'access level: BetterGI is closed, nothing to press'
    $file = Join-Path $Dir 'bgi-status.json'
    foreach ($case in @('{"accessLevel":"partial","fullAccess":false}', 'partial'), @('{"accessLevel":"full","fullAccess":true}', 'full'), @('{"fullAccess":true}', 'oldOn'), @('{"accessLevel":"restricted","fullAccess":false}', 'restricted')) {
        [IO.File]::WriteAllText($file, $case[0])
        Click $ui.RecheckBtn; Wait-Idle "access level $($case[1])"
        $text = T "access.$($case[1])"
        Assert ($script:access -eq $case[1] -and (Get-Part $ui.Access 0 'Info').Text.StartsWith($text)) "access level $($case[1]) is shown"
        Assert ($ui.SumText.Text.Contains($text) -eq (@('full', 'oldOn') -contains $case[1])) 'full access is also shown at the top'
        Save-Shot "7-access-$($case[1])"
    }
    Assert (-not (Test-Path (Join-Path $script:state.root 'User\mcp-access.json'))) 'the window does not write the old switch'
    Write-Output 'PASS access level'

    $height = $window.Height; $window.Height = $window.MinHeight; $window.UpdateLayout()
    foreach ($part in 'Access', 'Checks', 'Clients') { Click $ui["Nav$part"]; Assert ($ui["Nav$part"].IsChecked -and ($part -eq 'Clients') -eq ($ui.Scroll.VerticalOffset -lt 40)) "left side: $part" }
    $ui.Scroll.ScrollToEnd(); $ui.Scroll.UpdateLayout()
    Assert (-not $ui.NavClients.IsChecked) 'scrolling moves the mark along'
    Click $ui.NavClients; $window.Height = $height; $window.UpdateLayout()
    Write-Output 'PASS left side'

    foreach ($i in 0..1) { $ui.LangBox.SelectedIndex = $i; Wait-Idle 'language'; Set-Status ''; Save-Shot "6-$($script:langs[$i])"; Click (Get-Part $ui.Clients 9 'Go'); Save-Shot "8-cherry-$($script:langs[$i])"; Click-Answer 0 }
    Write-Output 'PASS languages'
} finally { $window.Close() }
