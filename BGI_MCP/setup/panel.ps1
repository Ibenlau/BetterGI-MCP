# Setup window: connect AI clients, see what is not ready, accounts, feedback. Opened by the two .cmd entries.
# ASCII only: PowerShell 5.1 reads files without a BOM in the system code page. All texts are in panel-lang.json.
# Every action is one "node gui.mjs <command>" call with JSON on stdout. Shared parts: ../accounts/panel-common.ps1
# -NoShow only defines everything; test-panel.ps1 uses it to drive the window.
param([string]$Node, [string]$Cli, [string]$Lang, [string]$PrefFile, [switch]$NoShow)
$ErrorActionPreference = 'Stop'

$here = $PSScriptRoot
$accountsDir = Join-Path $here '..\accounts'
if (-not $Cli) { $Cli = Join-Path $here 'gui.mjs' }
if (-not $Node) {
    $Node = Join-Path $here '..\node\node.exe'
    if (-not (Test-Path -LiteralPath $Node)) { $Node = 'node' }
}
. (Join-Path $accountsDir 'panel-common.ps1')
if (-not $NoShow) {
    Set-AppId 'BetterGI-MCP.Setup'
    if (-not (Enter-Single)) { exit 0 }
}

# ---------- texts. The language is shared with the account window: same file, other fields are kept ----------
$script:texts = [IO.File]::ReadAllText((Join-Path $here 'panel-lang.json'), [Text.Encoding]::UTF8) | ConvertFrom-Json
if (-not $PrefFile) { $PrefFile = Join-Path $accountsDir 'data\panel.json' }
function Read-Pref { try { return [IO.File]::ReadAllText($PrefFile, [Text.Encoding]::UTF8) | ConvertFrom-Json } catch { return [pscustomobject]@{} } }
function Save-Lang {
    try {
        $pref = Read-Pref
        $pref | Add-Member -NotePropertyName lang -NotePropertyValue $script:lang -Force
        [void][IO.Directory]::CreateDirectory((Split-Path -Parent $PrefFile))
        [IO.File]::WriteAllText($PrefFile, ($pref | ConvertTo-Json -Compress), (New-Object Text.UTF8Encoding $false))
    } catch { }
}
$saved = (Read-Pref).lang
if ($script:langs -contains $Lang) { $script:lang = $Lang }
elseif ($script:langs -contains $saved) { $script:lang = $saved }
else { $script:lang = Get-DefaultLang ([Globalization.CultureInfo]::CurrentCulture.Name) }

# ---------- window ----------
$rowXaml = Read-Xaml (Join-Path $here 'panel-row.xaml')
$window = [Windows.Markup.XamlReader]::Parse((Read-Xaml (Join-Path $here 'panel.xaml')))
Set-WindowIcon
$window.Height = [Math]::Min(880, [Windows.SystemParameters]::WorkArea.Height - 20)
$ui = @{}
foreach ($n in 'Main', 'Heading', 'LangBox', 'Summary', 'SumTitle', 'SumText', 'RecheckBtn', 'ClientsHead', 'Clients', 'ChecksHead', 'Checks', 'AccountsHead', 'Accounts', 'AccessHead', 'Access', 'Bar', 'Status', 'GuideBtn', 'FeedbackBtn', 'Overlay', 'AskBox', 'AskTitle', 'AskText', 'AskCheck', 'AskInput', 'AskButtons') {
    $ui[$n] = $window.FindName($n)
}
$script:state = $null      # last "state": clients, guide, root
$script:checks = $null     # last "check"
$script:acc = $null        # last "accounts"
$script:bgiRoot = ''       # picked by the user when BetterGI.exe is not above this folder
$script:busy = $false
$script:feedbackExe = Join-Path $here '..\..\BetterGI-MCP.update.exe'

function Start-Gui([string[]]$What, $Ctx, [scriptblock]$Then) {
    $tail = @('--lang', $script:lang)
    if ($script:bgiRoot) { $tail += @('--bgi-root', $script:bgiRoot) }
    Start-Cli ($What + $tail) $Ctx $Then
}
function Set-Busy([bool]$On, [string]$Text = '') {
    $script:busy = $On
    foreach ($n in 'Clients', 'Accounts', 'Access', 'RecheckBtn', 'LangBox') { $ui[$n].IsEnabled = -not $On }
    $ui.Bar.Visibility = $(if ($On) { 'Visible' } else { 'Collapsed' })
    if ($On) { Set-Status $Text }
}
function Get-ErrorText($e) {
    $s = T ('err.' + $e.code)
    if ($s -eq ('err.' + $e.code)) { return T 'err.other' @{ msg = $e.message; code = $e.code } }
    return $s
}

# ---------- rows ----------
$script:colors = @{ ok = '#2E9E68'; bad = '#D9822B'; off = '#B4BAC6'; danger = '#C62828' }
# $Go: @(text, style, scriptblock) or $null. $Menu: @(@(text, scriptblock), ...). Both scriptblocks see $this.Tag
function Add-Row($Panel, [string]$Color, [string]$Name, [string]$Info, $Tag, $Go, [object[]]$Menu) {
    $row = [Windows.Markup.XamlReader]::Parse($rowXaml)
    $row.FindName('Dot').Fill = Get-Brush $script:colors[$Color]
    $row.FindName('Name').Text = $Name
    $row.FindName('Info').Text = $Info
    if (-not $Info) { $row.FindName('Info').Visibility = 'Collapsed' }
    $b = $row.FindName('Go')
    if ($Go) {
        $b.Content = $Go[0]; $b.Style = $window.FindResource($Go[1]); $b.Tag = $Tag; $b.Add_Click($Go[2])
        [Windows.Automation.AutomationProperties]::SetName($b, "$($Go[0]) $Name")
    } else { $b.Visibility = 'Collapsed' }
    $more = $row.FindName('More')
    if ($Menu) {
        $more.Content = [string][char]0x22EF
        $more.Style = $window.FindResource('Flat')
        $more.ToolTip = T 'more'
        [Windows.Automation.AutomationProperties]::SetName($more, "$(T 'more') $Name")
        $cm = New-Object Windows.Controls.ContextMenu
        $cm.Style = $window.FindResource('Menu')
        foreach ($m in $Menu) {
            $item = New-Object Windows.Controls.MenuItem
            $item.Header = $m[0]; $item.Style = $window.FindResource('MenuRow'); $item.Tag = $Tag
            $item.Add_Click($m[1])
            [void]$cm.Items.Add($item)
        }
        $more.ContextMenu = $cm
        $more.Add_Click({ $this.ContextMenu.PlacementTarget = $this; $this.ContextMenu.IsOpen = $true })
    } else { $more.Visibility = 'Collapsed' }
    [void]$Panel.Children.Add($row)
}

function Show-Clients {
    $ui.Clients.Children.Clear()
    if (-not $script:state) { return }
    foreach ($c in $script:state.clients) {
        $color = $(switch ($c.state) { 'ok' { 'ok' } 'missing' { 'off' } 'off' { 'off' } default { 'bad' } })
        $go = $(switch ($c.state) {
            'off' { , @((T 'connect'), 'Primary', { Connect-Client $this.Tag }) }
            'other' { , @((T 'reconnect'), 'Primary', { Connect-Client $this.Tag }) }
            default { $null } })
        $menu = @()
        if ($c.connected) { $menu += , @((T 'disconnect'), { Show-Disconnect $this.Tag }) }
        if ($c.backups) { $menu += , @((T 'restore'), { Show-Backups $this.Tag }) }
        Add-Row $ui.Clients $color $c.name (T "client.$($c.state)") $c $go $menu
    }
    Add-Row $ui.Clients 'off' (T 'otherClient') (T 'otherClientText') $null @((T 'copy'), 'Btn', { Copy-Config }) $null
}
function Show-Checks {
    $ui.Checks.Children.Clear()
    $ui.ChecksHead.Visibility = $(if ($script:checks) { 'Visible' } else { 'Collapsed' })
    if (-not $script:checks) { return }
    $bad = @($script:checks | Where-Object { $_.status -ne 'ok' })
    foreach ($c in $bad) {
        $info = $c.detail + $(if ($c.code) { " [$($c.code)]" })
        if ($c.next) { $info += "`n" + $c.next }
        $go = $null
        if ($c.item -eq 'BetterGI.exe') { $go = @((T 'pick'), 'Primary', { if (Find-Root) { Update-State } }); $info = T 'pickText' }
        Add-Row $ui.Checks $(if ($c.status -eq 'bad') { 'bad' } else { 'off' }) $c.item $info $null $go $null
    }
    $good = @($script:checks | Where-Object { $_.status -eq 'ok' } | ForEach-Object { $_.item })
    if ($good.Count) { Add-Row $ui.Checks 'ok' (T $(if ($bad.Count) { 'restOk' } else { 'allOk' })) ($good -join (T 'sep')) $null $null $null }
}
function Show-Accounts {
    $ui.Accounts.Children.Clear()
    Add-Row $ui.Accounts 'off' (T 'switcher') (T 'switcherText') $null @((T 'open'), 'Btn', { Open-Switcher }) $null
    if (-not $script:acc) { return }
    $on = $script:acc.ai
    $stale = $on -and $script:acc.runner -ne 'on' -and $script:acc.needsRunner # the folder was moved, or Claude came later
    $go = $(if ($stale) { , @((T 'fix'), 'Primary', { Set-Ai 'on' }) } elseif ($on) { , @((T 'turnOff'), 'Btn', { Show-AiOff }) } else { , @((T 'turnOn'), 'Btn', { Show-AiOn }) })
    $menu = @()
    if ($stale) { $menu += , @((T 'turnOff'), { Show-AiOff }) }
    Add-Row $ui.Accounts $(if ($stale) { 'bad' } elseif ($on) { 'ok' } else { 'off' }) (T 'ai') (T $(if ($stale) { 'aiStale' } elseif ($on) { 'aiOnNow' } else { 'aiOffNow' })) $null $go $menu
}
function Show-Access {
    $ui.Access.Children.Clear()
    $on = Get-FullAccess
    $go = $(if ($on) { @((T 'turnOff'), 'Btn', { Set-FullAccess $false }) } else { @((T 'turnOn'), 'Btn', { Show-FullAccess }) })
    Add-Row $ui.Access $(if ($on) { 'danger' } else { 'off' }) (T 'access') (T $(if ($on) { 'accessOnNow' } else { 'accessOffNow' })) $null $go $null
    if ($on) { foreach ($n in 'Name', 'Info') { $ui.Access.Children[0].FindName($n).Foreground = Get-Brush $script:colors.danger } }
}
# One sentence on top: what to do next. Routes (E12) are optional, so they do not count as a problem
function Show-Summary {
    $back = '#E9EDF5'; $title = T 'sum.loading'; $text = ''
    if ($script:state -and $script:checks) {
        $bad = @($script:checks | Where-Object { $_.status -eq 'bad' -and $_.code -ne 'E12' }).Count + @($script:state.clients | Where-Object { @('other', 'broken') -contains $_.state }).Count
        $connected = @($script:state.clients | Where-Object { $_.state -eq 'ok' }).Count
        $installed = @($script:state.clients | Where-Object { $_.state -ne 'missing' }).Count
        $back = '#FFF1DC'
        if ($bad) { $title = T 'sum.bad' @{ n = $bad }; $text = T 'sum.badText' }
        elseif (-not $installed) { $title = T 'sum.none'; $text = T 'sum.noneText' }
        elseif (-not $connected) { $title = T 'sum.off'; $text = T 'sum.offText' }
        else { $back = '#DDF3E7'; $title = T 'sum.ok'; $text = T 'sum.okText' }
    }
    if (Get-FullAccess) { $text = (@($text, "$(T 'access'): $(T 'accessOnNow')") | Where-Object { $_ }) -join "`n"; $back = '#FBE1E1' }
    $ui.Summary.Background = Get-Brush $back
    $ui.SumTitle.Text = $title
    $ui.SumText.Text = $text
    $ui.SumText.Visibility = $(if ($text) { 'Visible' } else { 'Collapsed' })
}
function Show-All {
    $window.Title = T 'title'
    $ui.Heading.Text = T 'title'
    foreach ($p in @('RecheckBtn', 'recheck'), @('GuideBtn', 'guide'), @('FeedbackBtn', 'feedback')) { $ui[$p[0]].Content = T $p[1] }
    foreach ($p in @('ClientsHead', 'clients'), @('ChecksHead', 'checks'), @('AccountsHead', 'accounts'), @('AccessHead', 'accessHead')) { $ui[$p[0]].Text = T $p[1] }
    Show-Summary; Show-Clients; Show-Checks; Show-Accounts; Show-Access
}

# ---------- loading ----------
# $Message: what to leave in the status line afterwards
function Update-State([string]$Message = '', [string]$Kind = 'info') {
    Set-Busy $true $(if ($Message) { $Message } else { T 'loading' })
    if ($Message) { Set-Status $Message $Kind }
    Start-Gui @('state') @{ Message = $Message } {
        param($r, $c)
        Set-Busy $false
        if ($r.error) { Set-Status (Get-ErrorText $r.error) 'bad'; return }
        $script:state = $r
        Show-Clients; Show-Summary; Show-Access
        if (-not $c.Message) { Set-Status '' }
    }
}
function Update-Checks {
    $script:checks = $null
    Show-Checks; Show-Summary
    $ui.RecheckBtn.IsEnabled = $false
    Start-Gui @('check') $null {
        param($r)
        $ui.RecheckBtn.IsEnabled = -not $script:busy
        if ($r.error) { Set-Status (Get-ErrorText $r.error) 'bad'; return }
        $script:checks = @($r.checks)
        Show-Checks; Show-Summary
    }
}
function Update-Accounts { Start-Gui @('accounts') $null { param($r) if (-not $r.error) { $script:acc = $r; Show-Accounts } } }
function Update-All { Update-State; Update-Checks; Update-Accounts }

# ---------- AI clients ----------
function Connect-Client($Client) {
    if (-not $script:state.root -and -not (Find-Root)) { return }
    Invoke-Change @('connect', $Client.id) (T 'done.connected' @{ name = $Client.name })
}
function Show-Disconnect($Client) {
    Show-Ask (T 'disconnectTitle' @{ name = $Client.name }) (T 'disconnectText') $Client @(@((T 'cancel'), 'Btn', $null), @((T 'disconnect'), 'Danger', {
        param($c) Invoke-Change @('disconnect', $c.id) (T 'done.disconnected' @{ name = $c.name })
    }))
}
# Success: one short sentence plus what to do in the client. Failure: the full text, it says how to fix it
function Invoke-Change([string[]]$What, [string]$Done) {
    Set-Busy $true (T 'working')
    Start-Gui $What $Done {
        param($r, $done)
        if ($r.error) { Set-Busy $false; Set-Status (Get-ErrorText $r.error) 'bad' }
        elseif ($r.ok) { Update-State ($done + $r.after) 'ok' }
        else { Update-State $r.text 'bad' }
    }
}
function Show-Backups($Client) {
    Set-Busy $true (T 'loading')
    Start-Gui @('backups', $Client.id) $Client {
        param($r, $c)
        Set-Busy $false
        if ($r.error) { Set-Status (Get-ErrorText $r.error) 'bad'; return }
        Set-Status ''
        $b = @($r.backups | Where-Object { $_.usable })
        if (-not $b.Count) { Set-Status (T 'noBackup') 'bad'; return }
        Show-Backup @{ List = $b; At = 0; Name = $c.name }
    }
}
# One backup at a time, newest first
function Show-Backup($Ctx) {
    $b = $Ctx.List[$Ctx.At]
    $buttons = @(, @((T 'cancel'), 'Btn', $null))
    if ($Ctx.At + 1 -lt $Ctx.List.Count) { $buttons += , @((T 'older'), 'Btn', { param($c) $c.At++; Show-Backup $c }) }
    $buttons += , @((T 'restoreGo'), 'Primary', { param($c) Invoke-Change @('restore', $c.List[$c.At].path) (T 'done.restored' @{ name = $c.Name }) })
    Show-Ask (T 'restoreTitle' @{ name = $b.name }) (T 'restoreText' @{ when = $b.when; about = $b.about; i = $Ctx.At + 1; n = $Ctx.List.Count }) $Ctx $buttons
}
function Copy-Config {
    if (-not $script:state.root -and -not (Find-Root)) { return }
    Start-Gui @('print') $null {
        param($r)
        if ($r.error) { Set-Status (Get-ErrorText $r.error) 'bad'; return }
        if (-not $r.ok) { Set-Status $r.text 'bad'; return }
        try { [Windows.Clipboard]::SetDataObject($r.json, $true); Set-Status (T 'done.copied') 'ok' } catch { Set-Status (T 'copyFailed') 'bad' }
    }
}
# Not inside a BetterGI folder: let the user point at BetterGI.exe
function Find-Root {
    $d = New-Object Microsoft.Win32.OpenFileDialog
    $d.Title = T 'pickExe'; $d.Filter = 'BetterGI.exe|BetterGI.exe'
    if (-not $d.ShowDialog($window)) { return $false }
    $script:bgiRoot = Split-Path -Parent $d.FileName
    $script:state.root = $script:bgiRoot
    Update-Checks; Show-Access
    return $true
}

# ---------- accounts ----------
function Open-Switcher { Start-Process -FilePath (Join-Path $PSHOME 'powershell.exe') -WindowStyle Hidden -ArgumentList ('-NoProfile -ExecutionPolicy Bypass -STA -File "{0}" -Node "{1}"' -f [IO.Path]::GetFullPath((Join-Path $accountsDir 'panel.ps1')), $Node) }
function Show-AiOn {
    Show-Ask (T 'ai') ((T 'aiOnText') + $(if ($script:acc.needsRunner) { "`n" + (T 'aiRunner') })) $null @(@((T 'cancel'), 'Btn', $null), @((T 'turnOn'), 'Primary', { Set-Ai 'on' }))
}
function Show-AiOff { Show-Ask (T 'ai') (T 'aiOffText') $null @(@((T 'cancel'), 'Btn', $null), @((T 'turnOff'), 'Primary', { Set-Ai 'off' })) }
function Set-Ai([string]$To) {
    Set-Busy $true (T 'working')
    $what = @("ai-$To")
    if ($To -eq 'on' -and $script:acc.needsRunner) { $what += 'runner' }
    Start-Gui $what $To {
        param($r, $to)
        Set-Busy $false
        if ($r.error) { Set-Status (Get-ErrorText $r.error) 'bad' }
        else { Set-Status ((@(T "done.ai$to") + @($r.warnings | Where-Object { $_ })) -join "`n") 'ok' }
        Update-Accounts
    }
}

# ---------- full access: BetterGI stops checking what a click would spend ----------
# BetterGI reads this file before every click. Written here and not in gui.mjs on purpose: no command turns it on, only a person at this window
function Get-AccessFile { if ($script:state.root) { Join-Path $script:state.root 'User\mcp-access.json' } }
function Get-FullAccess { try { $v = ([IO.File]::ReadAllText((Get-AccessFile)) | ConvertFrom-Json).fullAccess; return ($v -is [bool] -and $v) } catch { return $false } }
function Set-FullAccess([bool]$On) {
    try {
        $file = Get-AccessFile
        [void][IO.Directory]::CreateDirectory((Split-Path -Parent $file))
        [IO.File]::WriteAllText($file, (@{ fullAccess = $On } | ConvertTo-Json -Compress), (New-Object Text.UTF8Encoding $false))
        Set-Status (T $(if ($On) { 'done.accessOn' } else { 'done.accessOff' })) $(if ($On) { 'bad' } else { 'ok' })
    } catch { Set-Status (T 'accessFailed' @{ msg = $_.Exception.Message }) 'bad' }
    Show-Access; Show-Summary
}
# Red frame, and the red button works only after ticking the box. Cancel has the focus
function Show-FullAccess {
    if (-not $script:state.root -and -not (Find-Root)) { return }
    Show-Ask (T 'accessTitle') (T 'accessText') $null @(@((T 'cancel'), 'Btn', $null), @((T 'accessGo'), 'Danger', { Set-FullAccess $true }))
    $ui.AskBox.BorderThickness = 3
    $ui.AskTitle.Foreground = Get-Brush $script:colors.danger
    $ui.AskCheck.Content = T 'accessCheck'
    $ui.AskCheck.IsChecked = $false
    $ui.AskCheck.Visibility = 'Visible'
    $ui.AskButtons.Children[1].IsEnabled = $false
}
# not Click: screen readers tick the box without clicking it
$ui.AskCheck.Add_Checked({ $ui.AskButtons.Children[1].IsEnabled = $true })
$ui.AskCheck.Add_Unchecked({ $ui.AskButtons.Children[1].IsEnabled = $false })
$ui.Overlay.Add_IsVisibleChanged({
    if ($ui.Overlay.Visibility -eq 'Visible') { return }
    $ui.AskBox.BorderThickness = 0
    $ui.AskTitle.ClearValue([Windows.Controls.TextBlock]::ForegroundProperty)
    $ui.AskCheck.Visibility = 'Collapsed'
})

# ---------- events ----------
foreach ($l in $script:langs) { [void]$ui.LangBox.Items.Add($script:texts.$l.langName) }
$ui.LangBox.SelectedIndex = [array]::IndexOf($script:langs, $script:lang)
$ui.LangBox.Add_SelectionChanged({
    $script:lang = $script:langs[$ui.LangBox.SelectedIndex]
    Save-Lang
    Show-All
    Set-Status ''
    Update-Checks # their texts come from gui.mjs
})
$ui.RecheckBtn.Add_Click({ Update-All })
$ui.GuideBtn.Add_Click({
    $g = $(if ($script:state) { $script:state.guide })
    if ($g) { Start-Gui @('state') $null { param($r) if ($r.guide) { Start-Process -FilePath $r.guide } } } else { Set-Status (T 'noGuide') 'bad' }
})
$ui.FeedbackBtn.Add_Click({
    if (Test-Path -LiteralPath $script:feedbackExe) { Start-Process -FilePath $script:feedbackExe -ArgumentList '--feedback --from setup-window' } else { Set-Status (T 'noFeedback') 'bad' }
})
$script:jobTimer = New-Object Windows.Threading.DispatcherTimer
$script:jobTimer.Interval = [TimeSpan]::FromMilliseconds(100)
$script:jobTimer.Add_Tick({
    if ($script:showSignal -and $script:showSignal.WaitOne(0)) { Show-Front }
    Step-Jobs
})
$window.Add_Loaded({ $script:jobTimer.Start(); Update-All })
$window.Add_Closed({ $script:jobTimer.Stop() })
Show-All

if (-not $NoShow) {
    try { [void]$window.ShowDialog() } catch {
        [void][Windows.MessageBox]::Show($_.Exception.Message, (T 'title'))
        exit 1
    }
}
