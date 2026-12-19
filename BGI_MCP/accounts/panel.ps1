# Account panel: a small WPF window on top of accounts.mjs. Opened by the two .cmd entries.
# ASCII only: PowerShell 5.1 reads files without a BOM in the system code page. All texts are in panel-lang.json.
# It never sees credentials: every action is one "node accounts.mjs <command>" call,
# the result is JSON on stdout and "progress:<stage>" lines on stderr.
# -NoShow only defines everything; test-panel.ps1 uses it to drive the window.
param([string]$Node, [string]$Cli, [string]$Lang, [switch]$NoShow)
$ErrorActionPreference = 'Stop'

if (-not $Cli) { $Cli = Join-Path $PSScriptRoot 'accounts.mjs' }
if (-not $Node) {
    $Node = Join-Path $PSScriptRoot '..\node\node.exe'
    if (-not (Test-Path -LiteralPath $Node)) { $Node = 'node' }
}

# ---------- one window per folder ----------
# True for the first window. Otherwise asks that one to come to the front, and this process has nothing left to do.
# The signal stays set, so it also works while the first one is still loading.
function Enter-Single {
    $sha = [Security.Cryptography.SHA256]::Create()
    $id = [BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes([IO.Path]::GetFullPath($Cli).ToLowerInvariant())), 0, 8)
    $script:showSignal = New-Object Threading.EventWaitHandle $false, 'AutoReset', "Local\BetterGI-MCP-panel-$id-show"
    $script:single = New-Object Threading.Mutex $false, "Local\BetterGI-MCP-panel-$id"
    try { if ($script:single.WaitOne(0)) { return $true } } catch { return $true } # abandoned: the previous window was killed
    try { [void][BgiPanel.Native]::AllowSetForegroundWindow(-1) } catch { }
    [void]$script:showSignal.Set()
    return $false
}
function Show-Front {
    if ($window.WindowState -eq 'Minimized') { $window.WindowState = 'Normal' }
    [void]$window.Activate()
    $window.Topmost = $true; $window.Topmost = $false # on top even when Windows refuses the focus
}
if (-not $NoShow) {
    try {
        Add-Type -Namespace BgiPanel -Name Native -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool AllowSetForegroundWindow(int pid);
[DllImport("shell32.dll", CharSet = CharSet.Unicode)] public static extern int SetCurrentProcessExplicitAppUserModelID(string id);
'@
        # Own taskbar button with the window icon, instead of being grouped under PowerShell
        [void][BgiPanel.Native]::SetCurrentProcessExplicitAppUserModelID('BetterGI-MCP.AccountPanel')
    } catch { }
    if (-not (Enter-Single)) { exit 0 }
}
Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase

# ---------- texts and saved choices ----------
$script:texts = [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'panel-lang.json'), [Text.Encoding]::UTF8) | ConvertFrom-Json
$script:langs = @('zh-Hans', 'zh-Hant', 'en', 'ja')
$script:prefFile = Join-Path (Split-Path -Parent $Cli) 'data\panel.json'
$script:tabs = [ordered]@{ hk4e_global = 'TabGlobal'; hk4e_cn = 'TabCn' } # in the order shown; the first one opens until the user picks
function Read-Pref {
    $pref = @{ lang = ''; game = @($script:tabs.Keys)[0]; askedSave = $false }
    try {
        $saved = [IO.File]::ReadAllText($script:prefFile, [Text.Encoding]::UTF8) | ConvertFrom-Json
        if ($script:langs -contains $saved.lang) { $pref.lang = $saved.lang }
        if (@($script:tabs.Keys) -contains $saved.game) { $pref.game = $saved.game }
        $pref.askedSave = $saved.askedSave -eq $true
    } catch { }
    return $pref
}
$script:pref = Read-Pref

function Get-DefaultLang([string]$Name) {
    if ($Name -match '^ja') { return 'ja' }
    if ($Name -match '^zh-(Hant|TW|HK|MO)') { return 'zh-Hant' }
    if ($Name -match '^zh') { return 'zh-Hans' }
    return 'en'
}
if ($script:langs -contains $Lang) { $script:lang = $Lang }
elseif ($script:pref.lang) { $script:lang = $script:pref.lang }
else { $script:lang = Get-DefaultLang ([Globalization.CultureInfo]::CurrentCulture.Name) }

function T([string]$Key, [hashtable]$Vars = @{}) {
    $s = $script:texts.($script:lang).$Key
    if ($null -eq $s) { return $Key }
    foreach ($k in $Vars.Keys) { $s = $s.Replace("{$k}", [string]$Vars[$k]) }
    return $s
}
function Save-Pref {
    try {
        [void][IO.Directory]::CreateDirectory((Split-Path -Parent $script:prefFile))
        $json = @{ lang = $script:lang; game = $script:pref.game; askedSave = $script:pref.askedSave } | ConvertTo-Json -Compress
        [IO.File]::WriteAllText($script:prefFile, $json, (New-Object Text.UTF8Encoding $false))
    } catch { }
}

# ---------- window ----------
# Layout and styles: panel.xaml (window) and panel-card.xaml (one account)
function Read-Xaml([string]$Name) { return [IO.File]::ReadAllText((Join-Path $PSScriptRoot $Name), [Text.Encoding]::UTF8) }
$xaml = Read-Xaml 'panel.xaml'
$cardXaml = Read-Xaml 'panel-card.xaml'
$window = [Windows.Markup.XamlReader]::Parse($xaml)
try {
    $ico = New-Object IO.MemoryStream (, [IO.File]::ReadAllBytes((Join-Path $PSScriptRoot 'panel.ico')))
    $window.Icon = [Windows.Media.Imaging.BitmapFrame]::Create($ico, 'None', 'OnLoad')
} catch { }
$ui = @{}
foreach ($n in 'Main', 'TabCn', 'TabGlobal', 'LangBox', 'Banner', 'BannerText', 'BannerBtn', 'List', 'AddBtn', 'Bar', 'Status', 'Hint', 'UacRow', 'UacText', 'UacBtn', 'Overlay', 'AskTitle', 'AskText', 'AskInput', 'AskButtons') {
    $ui[$n] = $window.FindName($n)
}
$script:avatarColors = '#2F62C9', '#2E7D5B', '#A8562A', '#7A4BB0', '#A33A63', '#2B7A8C'
$script:data = $null       # last overview
$script:uac = $null        # last "uac-free status"
$script:busy = $false
$script:gameOn = $false     # the region shown is running
$script:otherOn = ''       # another region that is running: the game allows only one at a time
$script:jobs = New-Object Collections.ArrayList
$script:askActions = @()
$script:lastRefresh = [DateTime]::MinValue
$script:closeWarned = $false
$script:lookedUnsaved = $false

function Get-Brush([string]$Hex) { (New-Object Windows.Media.BrushConverter).ConvertFromString($Hex) }

# ---------- running accounts.mjs without blocking the window ----------
function ConvertTo-Arg([string]$s) {
    if ($s -ne '' -and $s -notmatch '[\s"]') { return $s }
    $r = [regex]::Replace($s, '(\\*)"', '$1$1\"')
    $r = [regex]::Replace($r, '(\\+)$', '$1$1')
    return '"' + $r + '"'
}
# $Then gets ($result, $ctx). $result.error is set when the command failed
function Start-Cli([string[]]$CliArgs, $Ctx, [scriptblock]$Then) {
    $psi = New-Object Diagnostics.ProcessStartInfo
    $psi.FileName = $Node
    $psi.Arguments = (@($Cli) + $CliArgs | ForEach-Object { ConvertTo-Arg $_ }) -join ' '
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $psi.StandardOutputEncoding = [Text.Encoding]::UTF8
    $psi.StandardErrorEncoding = [Text.Encoding]::UTF8
    try { $p = [Diagnostics.Process]::Start($psi) } catch {
        & $Then ([pscustomobject]@{ error = [pscustomobject]@{ code = 'NODE_MISSING'; message = $_.Exception.Message } }) $Ctx
        return
    }
    [void]$script:jobs.Add(@{ Proc = $p; Out = $p.StandardOutput.ReadToEndAsync(); Err = $p.StandardError.ReadLineAsync(); Then = $Then; Ctx = $Ctx })
}
function Step-Jobs {
    foreach ($job in @($script:jobs)) {
        while ($job.Err -and $job.Err.IsCompleted) {
            $line = $job.Err.Result
            if ($null -eq $line) { $job.Err = $null; break }
            if ($line -match '^progress:(\w+)$') { $ui.Status.Text = Get-StageText $Matches[1] }
            $job.Err = $job.Proc.StandardError.ReadLineAsync()
        }
        if (-not $job.Out.IsCompleted) { continue }
        $script:jobs.Remove($job)
        $result = $null
        try { $result = $job.Out.Result | ConvertFrom-Json } catch { }
        if ($null -eq $result) { $result = [pscustomobject]@{ error = [pscustomobject]@{ code = 'NO_RESULT'; message = '' } } }
        & $job.Then $result $job.Ctx
    }
}

# ---------- state shown in the window ----------
function Set-Status([string]$Text, [string]$Kind = 'info') {
    $ui.Status.Text = $Text
    $ui.Status.Foreground = Get-Brush $(switch ($Kind) { 'ok' { '#1F6B47' } 'bad' { '#B42F2F' } default { '#555D6B' } })
}
function Set-Busy([bool]$On, [string]$Text = '') {
    $script:busy = $On
    $script:closeWarned = $false
    $ui.List.IsEnabled = -not $On
    foreach ($n in 'AddBtn', 'TabCn', 'TabGlobal', 'BannerBtn', 'LangBox', 'UacBtn') { $ui[$n].IsEnabled = -not $On }
    $ui.Bar.Visibility = $(if ($On) { 'Visible' } else { 'Collapsed' })
    if ($On) { Set-Status $Text }
}
function Get-ErrorText($e) {
    $s = T ('err.' + $e.code)
    if ($s -eq ('err.' + $e.code)) { return T 'err.other' @{ msg = $e.message; code = $e.code } }
    return $s.Replace('{uid}', [string]$e.details.logged_in_uid)
}
# No-UAC tasks are there for the region shown
function Test-NoUac { $g = $script:uac.games.($script:pref.game); return [bool]($g -and $g.tasks_present) }
function Get-StageText([string]$Stage) {
    $s = T "stage.$Stage"
    if (@('switch', 'closeAndSwitch', 'closing', 'launching') -contains $Stage -and -not (Test-NoUac)) { $s += T 'uacHint' }
    return $s
}
# HoYoverse keeps every remembered sign-in when adding, so its steps differ
function Get-AddText([string]$Key, [hashtable]$Vars = @{}) { T $(if ($script:pref.game -eq 'hk4e_global') { "${Key}Keep" } else { $Key }) $Vars }
function Get-CurrentId {
    $c = $script:data.current
    if ($c.state -eq 'matched') { return $c.account.id }
    if ($c.state -eq 'not_entered') { return $c.expected.id }
    return $null
}

function Show-Accounts {
    $ui.List.Children.Clear()
    $ui.Banner.Visibility = 'Collapsed'
    if ($null -eq $script:data) { return }
    $currentId = Get-CurrentId
    $accounts = @($script:data.accounts)
    $i = 0
    foreach ($a in $accounts) {
        $card = [Windows.Markup.XamlReader]::Parse($cardXaml)
        $f = { param($n) $card.FindName($n) }
        (& $f 'Avatar').Background = Get-Brush $script:avatarColors[$i % $script:avatarColors.Count]
        (& $f 'Letter').Text = [Globalization.StringInfo]::GetNextTextElement([string]$a.alias).ToUpper()
        (& $f 'Alias').Text = $a.alias
        (& $f 'Alias').ToolTip = $a.alias
        (& $f 'Uid').Text = $(if ($a.uid) { "UID $($a.uid)" } else { T 'noUid' })
        if ($a.last_switched_at) {
            (& $f 'Used').Text = T 'lastUsed' @{ time = ([DateTime]$a.last_switched_at).ToLocalTime().ToString('MM-dd HH:mm') }
        } else { (& $f 'Used').Visibility = 'Collapsed' }
        $isCurrent = $a.id -eq $currentId
        $badge = & $f 'Badge'
        if ($isCurrent) {
            (& $f 'BadgeText').Text = T 'current'; (& $f 'BadgeText').Foreground = Get-Brush '#1F6B47'; $badge.Background = Get-Brush '#DDF3E7'
            $card.BorderBrush = Get-Brush '#7CC3A0'
        } elseif ($a.status -eq 'expired') {
            (& $f 'BadgeText').Text = T 'expired'; (& $f 'BadgeText').Foreground = Get-Brush '#8A4B10'; $badge.Background = Get-Brush '#FCE8D2'
        } else { $badge.Visibility = 'Collapsed' }
        $go = & $f 'Go'
        $go.Tag = $a
        $go.Style = $window.FindResource($(if ($isCurrent) { 'Btn' } else { 'Primary' }))
        $go.Content = $(if (-not $isCurrent) { T 'switch' } elseif ($script:gameOn) { T 'inUse' } else { T 'start' })
        $go.IsEnabled = -not ($isCurrent -and $script:gameOn)
        $go.Add_Click({ Start-Switch $this.Tag @() })
        $more = & $f 'More'
        $more.Content = [string][char]0x22EF
        $more.Style = $window.FindResource('Flat')
        $more.ToolTip = T 'more'
        [Windows.Automation.AutomationProperties]::SetName($more, (T 'more'))
        $menu = New-Object Windows.Controls.ContextMenu
        $menu.Style = $window.FindResource('Menu')
        foreach ($m in @(@('rename', { Show-Rename $this.Tag }), @('relogin', { Show-Relogin $this.Tag }), @('remove', { Show-Remove $this.Tag }))) {
            $item = New-Object Windows.Controls.MenuItem
            $item.Header = T $m[0]
            $item.Style = $window.FindResource('MenuRow')
            $item.Tag = $a
            $item.Add_Click($m[1])
            [void]$menu.Items.Add($item)
        }
        $more.ContextMenu = $menu
        $more.Add_Click({ $this.ContextMenu.PlacementTarget = $this; $this.ContextMenu.IsOpen = $true })
        [void]$ui.List.Children.Add($card)
        $i++
    }
    if (-not $accounts.Count) {
        $tb = New-Object Windows.Controls.TextBlock
        $tb.Text = T 'empty'; $tb.TextWrapping = 'Wrap'; $tb.TextAlignment = 'Center'; $tb.Margin = '20,60,20,20'; $tb.Foreground = Get-Brush '#6B7280'; $tb.LineHeight = 24
        [void]$ui.List.Children.Add($tb)
    }
    if ($script:data.current.state -eq 'unsaved') {
        $ui.BannerText.Text = T 'unsavedBanner'
        $ui.BannerBtn.Content = T 'save'
        $ui.Banner.Visibility = 'Visible'
    }
}

function Show-Texts {
    $window.Title = T 'title'
    $ui.TabCn.Content = T 'cn'
    $ui.TabGlobal.Content = T 'global'
    foreach ($game in $script:tabs.Keys) {
        $on = $script:pref.game -eq $game
        $tab = $ui[$script:tabs[$game]]
        $tab.Background = $(if ($on) { Get-Brush '#DCE5F8' } else { [Windows.Media.Brushes]::Transparent })
        $tab.Foreground = Get-Brush $(if ($on) { '#234A9A' } else { '#555D6B' })
    }
    $ui.AddBtn.Content = '+  ' + (T 'add')
    $ui.Hint.Text = T 'hint'
    $ui.UacText.Text = T $(if (Test-NoUac) { 'uacOn' } else { 'uacOff' })
    $ui.UacBtn.Content = T $(if (Test-NoUac) { 'uacDisable' } else { 'uacEnable' })
}
# The row stays hidden until the state is known
function Update-Uac {
    Start-Cli @('uac-free', 'status') $null { param($r) if (-not $r.error) { $script:uac = $r; $ui.UacRow.Visibility = 'Visible'; Show-Texts } }
}

# Regions whose game is running now
function Get-OpenGames {
    $mine = [Diagnostics.Process]::GetCurrentProcess().SessionId
    Get-Process -Name YuanShen, GenshinImpact -ErrorAction SilentlyContinue | Where-Object { $_.SessionId -eq $mine } |
        ForEach-Object { if ($_.ProcessName -eq 'YuanShen') { 'hk4e_cn' } else { 'hk4e_global' } } | Select-Object -Unique
}
function Get-Other($Open) { return [string](@($Open) | Where-Object { $_ -and $_ -ne $script:pref.game } | Select-Object -First 1) }
function Get-Region([string]$Game) { return T $(if ($Game -eq 'hk4e_global') { 'global' } else { 'cn' }) }
function Get-GameText {
    if ($script:gameOn) { return T 'gameOn' }
    if ($script:otherOn) { return T 'gameOther' @{ region = (Get-Region $script:otherOn) } }
    return T 'gameOff'
}
# $Message: what to leave in the status line afterwards. Without it, says whether the game is running
function Update-List([string]$Message = '', [string]$Kind = 'info') {
    Set-Busy $true $(if ($Message) { $Message } else { T 'loading' })
    if ($Message) { Set-Status $Message $Kind }
    Start-Cli @('overview', '--game', $script:pref.game) @{ Message = $Message; Kind = $Kind } {
        param($r, $c)
        Set-Busy $false
        $script:lastRefresh = [DateTime]::UtcNow
        if ($r.error) { Set-Status (Get-ErrorText $r.error) 'bad'; return }
        $script:data = $r
        $script:gameOn = [bool]$r.current.is_game_running
        $script:otherOn = Get-Other $r.current.other_running
        Show-Accounts
        if (-not $c.Message) { Set-Status (Get-GameText) }
        Find-Unsaved
    }
}

# ---------- questions (shown inside the window) ----------
# $Buttons: @(text, style, scriptblock), ... ; the scriptblock gets ($ctx, $typedText)
function Show-Ask([string]$Title, [string]$Text, $Ctx, [object[]]$Buttons, $InputText = $null) {
    $ui.AskTitle.Text = $Title
    $ui.AskText.Text = $Text
    $ui.AskInput.Visibility = $(if ($null -eq $InputText) { 'Collapsed' } else { 'Visible' })
    $ui.AskInput.Text = [string]$InputText
    $ui.AskButtons.Children.Clear()
    $script:askActions = $Buttons
    $script:askCtx = $Ctx
    for ($i = 0; $i -lt $Buttons.Count; $i++) {
        $b = New-Object Windows.Controls.Button
        $b.Content = $Buttons[$i][0]
        $b.Style = $window.FindResource($Buttons[$i][1])
        $b.Margin = '8,8,0,0'
        $b.Padding = '11,7' # three buttons have to fit on one line in every language
        $b.Tag = $i
        $b.IsCancel = $null -eq $Buttons[$i][2]
        $b.IsDefault = $i -eq ($Buttons.Count - 1) -and $Buttons[$i][1] -eq 'Primary'
        $b.Add_Click({
            $action = $script:askActions[$this.Tag][2]
            $typed = $ui.AskInput.Text.Trim()
            if ($action -and $ui.AskInput.Visibility -eq 'Visible' -and -not $typed) { [void]$ui.AskInput.Focus(); return }
            $ui.Overlay.Visibility = 'Collapsed'
            $ui.Main.IsEnabled = $true
            if ($action) { & $action $script:askCtx $typed }
        })
        [void]$ui.AskButtons.Children.Add($b)
    }
    $ui.Main.IsEnabled = $false
    $ui.Overlay.Visibility = 'Visible'
    if ($null -ne $InputText) { [void]$ui.AskInput.Focus(); $ui.AskInput.SelectAll() }
    else {
        # Enter must not delete anything: with a red last button, start on the first one (cancel)
        $last = $Buttons.Count - 1
        [void]$ui.AskButtons.Children[$(if ($Buttons[$last][1] -eq 'Danger') { 0 } else { $last })].Focus()
    }
}

# The two questions every closing/replacing action may need. $Ctx.Again gets ($ctx) with the agreed flags added
function Show-AskClose($Ctx) {
    $open = @(Get-OpenGames)
    $other = $(if ($open -notcontains $script:pref.game) { Get-Other $open })
    $text = $(if ($other) { T 'closeTextOther' @{ region = (Get-Region $other) } } else { T 'closeText' })
    if (-not (Test-NoUac)) { $text += "`n" + (T 'uacHint').Trim() }
    Show-Ask (T 'closeTitle') $text $Ctx @(@((T 'cancel'), 'Btn', $null), @((T 'closeGo'), 'Primary', {
        param($c) $c.Flags += '--force-close'; & $c.Again $c
    }))
}
function Show-AskUnsaved($Ctx) {
    Show-Ask (T 'unsavedTitle') $(if ($Ctx.Who) { Get-AddText 'unsavedText' } else { T 'unsavedText' }) $Ctx @(
        @((T 'cancel'), 'Btn', $null),
        @((T 'unsavedDrop'), 'Danger', { param($c) $c.Flags += '--discard-unsaved'; & $c.Again $c }),
        @((T 'unsavedSave'), 'Primary', { param($c) Show-SaveCurrent $c }))
}
# true when the error was turned into a question
function Resolve-ByAsking($e, $Ctx) {
    if ($e.code -eq 'GAME_RUNNING' -and $Ctx.Flags -notcontains '--force-close') { Show-AskClose $Ctx; return $true }
    if ($e.code -eq 'UNSAVED_LOGIN' -and $Ctx.Flags -notcontains '--discard-unsaved') { Show-AskUnsaved $Ctx; return $true }
    return $false
}

# ---------- actions ----------
# The game was just started: an open BetterGI does not notice by itself, so tell it. Adds to the status line; silent when BetterGI is not there
function Connect-BetterGI {
    Start-Cli @('attach') $ui.Status.Text {
        param($r, $said)
        if (-not $r.bettergi -or $script:busy -or $ui.Status.Text -ne $said) { return }
        if ($r.bettergi.attached) { $ui.Status.Text = $said + (T 'bgiOn') }
        elseif (@('stopped_by_user', 'user_stopped') -notcontains $r.bettergi.code) { $ui.Status.Text = $said + (T 'bgiOff') } # otherwise the user chose so
    }
}
function Start-Switch($Account, [string[]]$Flags) {
    $ctx = @{ Account = $Account; Flags = @($Flags); Again = { param($c) Invoke-Switch $c } }
    $open = @(Get-OpenGames)
    $playing = $Account.id -eq (Get-CurrentId) -and $open -contains $script:pref.game
    if ($open.Count -and -not $playing) { Show-AskClose $ctx } else { Invoke-Switch $ctx }
}
function Invoke-Switch($Ctx) {
    Set-Busy $true (Get-StageText $(if ($Ctx.Flags -contains '--force-close') { 'closeAndSwitch' } else { 'switch' }))
    Start-Cli (@('switch', $Ctx.Account.id, '--launch', '--game', $script:pref.game) + $Ctx.Flags) $Ctx {
        param($r, $c)
        Set-Busy $false
        if ($r.error) {
            if (Resolve-ByAsking $r.error $c) { Set-Status ''; return }
            Update-List (Get-ErrorText $r.error) 'bad'; return
        }
        if ($r.launch -and -not $r.launch.launched) { Update-List (T 'done.noLaunch' @{ name = $c.Account.alias; why = (Get-ErrorText $r.launch.error) }) 'bad' }
        else { Update-List (T 'done.switched' @{ name = $c.Account.alias }) 'ok'; Connect-BetterGI }
    }
}

function Show-Add {
    Show-Ask (T 'add') (Get-AddText 'addText') @{ Flags = @(); Who = @(); Name = ''; Again = { param($c) Invoke-Add $c } } @(@((T 'cancel'), 'Btn', $null), @((T 'next'), 'Primary', {
        param($c, $typed) $c.Name = $typed; $c.Who = @('--alias', $typed)
        if (@(Get-OpenGames).Count) { Show-AskClose $c } else { Invoke-Add $c }
    })) ''
}
function Show-Relogin($Account) {
    Show-Ask (T 'relogin') (Get-AddText 'reloginText' @{ name = $Account.alias; uid = $(if ($Account.uid) { "UID $($Account.uid)" } else { '' }) }) @{ Flags = @(); Who = @('--update', $Account.id); Name = $Account.alias; Again = { param($c) Invoke-Add $c } } @(@((T 'cancel'), 'Btn', $null), @((T 'next'), 'Primary', {
        param($c) if (@(Get-OpenGames).Count) { Show-AskClose $c } else { Invoke-Add $c }
    }))
}
function Invoke-Add($Ctx) {
    Set-Busy $true (Get-StageText 'launching')
    Start-Cli (@('add') + $Ctx.Who + @('--game', $script:pref.game) + $Ctx.Flags) $Ctx {
        param($r, $c)
        Set-Busy $false
        if ($r.error) {
            if (Resolve-ByAsking $r.error $c) { Set-Status ''; return }
            Update-List (Get-ErrorText $r.error) 'bad'
        } elseif ($r.added) { Update-List (T 'done.added' @{ name = $r.account.alias }) 'ok'; Connect-BetterGI }
        elseif ($r.cancelled) { Update-List (T $(if ($r.restored) { 'done.restored' } else { 'done.cancelled' }) @{ name = $r.restored }) }
        else { Update-List (T 'done.timedOut') 'bad' }
    }
}

# $Next: the interrupted action to go on with after saving, or $null
function Show-SaveCurrent($Next) {
    Show-Ask (T 'save') (T 'saveText') @{ Next = $Next } @(@((T 'cancel'), 'Btn', $null), @((T 'save'), 'Primary', {
        param($c, $typed)
        Set-Busy $true (T 'stage.saving')
        Start-Cli @('capture', '--alias', $typed, '--game', $script:pref.game) $c {
            param($r, $c)
            Set-Busy $false
            if ($r.error) { Update-List (Get-ErrorText $r.error) 'bad' }
            elseif ($c.Next) { & $c.Next.Again $c.Next }
            else { Update-List (T 'done.saved' @{ name = $r.account.alias }) 'ok' }
        }
    })) ''
}
# First time only: offers to save the accounts signed in now, both regions at once. Nothing is saved without the click.
# Asked at most once; after "not now" the banner is still there
function Find-Unsaved {
    if ($script:lookedUnsaved -or $script:pref.askedSave) { return }
    $script:lookedUnsaved = $true
    Start-Cli @('unsaved') $null {
        param($r)
        $found = @($r.unsaved | Where-Object { $_ })
        if (-not $found.Count -or $script:busy -or $ui.Overlay.Visibility -eq 'Visible') { return }
        $script:pref.askedSave = $true
        Save-Pref
        $lines = ($found | ForEach-Object { "$(Get-Region $_.game_biz)  UID $($_.uid)" }) -join "`n"
        Show-Ask (T 'foundTitle') (T 'foundText' @{ list = $lines }) $found @(@((T 'foundSkip'), 'Btn', $null), @((T 'save'), 'Primary', { param($c) Save-Found $c }))
    }
}
function Save-Found($Found) {
    Set-Busy $true (T 'stage.saving')
    Start-Cli (@('save-unsaved') + @($Found | ForEach-Object { "$($_.game_biz):$($_.uid)" })) $null {
        param($r)
        Set-Busy $false
        if ($r.error) { Update-List (Get-ErrorText $r.error) 'bad'; return }
        $saved = @($r.saved | Where-Object { $_ })
        if (-not $saved.Count) { Update-List (T 'done.foundNone') 'bad'; return }
        if (@($saved | ForEach-Object { $_.game_biz }) -notcontains $script:pref.game) { # show the region where something is now
            $script:pref.game = $saved[0].game_biz
            Save-Pref
            Show-Texts
        }
        Update-List (T 'done.found' @{ names = (($saved | ForEach-Object { "UID $($_.uid)" }) -join ', ') }) 'ok'
    }
}
function Show-Rename($Account) {
    Show-Ask (T 'rename') (T 'renameText') $Account @(@((T 'cancel'), 'Btn', $null), @((T 'ok'), 'Primary', {
        param($a, $typed)
        Set-Busy $true (T 'loading')
        Start-Cli @('edit', $a.id, '--alias', $typed) $null { param($r) Set-Busy $false; if ($r.error) { Set-Status (Get-ErrorText $r.error) 'bad' } else { Update-List } }
    })) $Account.alias
}
function Show-Remove($Account) {
    Show-Ask (T 'removeTitle' @{ name = $Account.alias }) (T 'removeText') $Account @(@((T 'cancel'), 'Btn', $null), @((T 'remove'), 'Danger', {
        param($a)
        Set-Busy $true (T 'loading')
        Start-Cli @('remove', $a.id) $a { param($r, $a) Set-Busy $false; if ($r.error) { Set-Status (Get-ErrorText $r.error) 'bad' } else { Update-List (T 'done.removed' @{ name = $a.alias }) 'ok' } }
    }))
}

# No-UAC mode. The question is for players: what it does, which games, can be undone. Tasks, signature and limits are in README.md
function Show-Uac {
    if (Test-NoUac) {
        Show-Ask (T 'uacOffTitle') (T 'uacOffText') 'off' @(@((T 'cancel'), 'Btn', $null), @((T 'uacDisable'), 'Primary', { param($c) Set-Uac $c }))
        return
    }
    Set-Busy $true (T 'loading')
    Start-Cli @('uac-free', 'plan') $null {
        param($r)
        Set-Busy $false
        if ($r.error) { Set-Status (Get-ErrorText $r.error) 'bad'; return }
        if (-not @($r.games).Count) { Set-Status (T 'err.GAME_PATH_UNKNOWN') 'bad'; return }
        Set-Status ''
        $games = (@($r.games) | ForEach-Object { T 'gameName' @{ region = (Get-Region $_.biz) } }) -join "`n"
        Show-Ask (T 'uacTitle') (T 'uacText' @{ games = $games }) 'on' @(@((T 'cancel'), 'Btn', $null), @((T 'uacEnable'), 'Primary', { param($c) Set-Uac $c }))
    }
}
function Set-Uac([string]$To) {
    Set-Busy $true (T 'stage.uac')
    Start-Cli @('uac-free', $To) $To {
        param($r, $c)
        Set-Busy $false
        if ($r.error) { Set-Status (Get-ErrorText $r.error) 'bad' } else { Set-Status (T $(if ($c -eq 'on') { 'done.uacOn' } else { 'done.uacOff' })) 'ok' }
        Update-Uac
    }
}

# ---------- events ----------
foreach ($l in $script:langs) { [void]$ui.LangBox.Items.Add($script:texts.$l.langName) }
$ui.LangBox.SelectedIndex = [array]::IndexOf($script:langs, $script:lang)
$ui.LangBox.Add_SelectionChanged({
    $script:lang = $script:langs[$ui.LangBox.SelectedIndex]
    Save-Pref
    Show-Texts
    Show-Accounts
    if (-not $script:busy) { Set-Status (Get-GameText) }
})
function Select-Game([string]$Game) {
    if ($script:pref.game -eq $Game) { return }
    $script:pref.game = $Game
    Save-Pref
    $script:data = $null
    Show-Texts
    Show-Accounts
    Update-List
}
$ui.TabCn.Add_Click({ Select-Game 'hk4e_cn' })
$ui.TabGlobal.Add_Click({ Select-Game 'hk4e_global' })
$ui.AddBtn.Add_Click({ Show-Add })
$ui.BannerBtn.Add_Click({ Show-SaveCurrent $null })
$ui.UacBtn.Add_Click({ Show-Uac })

$script:jobTimer = New-Object Windows.Threading.DispatcherTimer
$script:jobTimer.Interval = [TimeSpan]::FromMilliseconds(120)
$script:jobTimer.Add_Tick({
    if ($script:showSignal -and $script:showSignal.WaitOne(0)) { Show-Front }
    Step-Jobs
})
# The game may be opened or closed outside this window
$script:gameTimer = New-Object Windows.Threading.DispatcherTimer
$script:gameTimer.Interval = [TimeSpan]::FromSeconds(3)
$script:gameTimer.Add_Tick({
    if ($script:busy -or $ui.Overlay.Visibility -eq 'Visible' -or $null -eq $script:data) { return }
    $open = @(Get-OpenGames)
    if (($open -contains $script:pref.game) -ne $script:gameOn -or (Get-Other $open) -ne $script:otherOn) { Update-List }
})
$window.Add_Activated({
    if (-not $script:busy -and $ui.Overlay.Visibility -ne 'Visible' -and ([DateTime]::UtcNow - $script:lastRefresh).TotalSeconds -gt 10 -and $script:data) { Update-List }
})
# Closing while something runs: warn once; accounts.mjs finishes on its own if the user closes anyway
$window.Add_Closing({
    param($s, $e)
    if ($script:busy -and $script:data -and -not $script:closeWarned) { $e.Cancel = $true; $script:closeWarned = $true; $ui.Status.Text = T 'stillBusy' }
})
$window.Add_Loaded({ $script:jobTimer.Start(); $script:gameTimer.Start(); Update-List; Update-Uac })
$window.Add_Closed({ $script:jobTimer.Stop(); $script:gameTimer.Stop() })
Show-Texts

if (-not $NoShow) {
    try { [void]$window.ShowDialog() } catch {
        [void][Windows.MessageBox]::Show($_.Exception.Message, (T 'title'))
        exit 1
    }
}
