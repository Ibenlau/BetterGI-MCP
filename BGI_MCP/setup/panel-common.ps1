# Look, texts and background jobs of the setup window. Dot-sourced by panel.ps1.
# ASCII only: PowerShell 5.1 reads files without a BOM in the system code page.
# The caller sets $Node and $Cli (the .mjs that does the work), then $window, $ui and $script:texts / $script:lang.
Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase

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
# Own taskbar button with the window icon, instead of being grouped under PowerShell
function Set-AppId([string]$Id) {
    try {
        Add-Type -Namespace BgiPanel -Name Native -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool AllowSetForegroundWindow(int pid);
[DllImport("shell32.dll", CharSet = CharSet.Unicode)] public static extern int SetCurrentProcessExplicitAppUserModelID(string id);
[DllImport("dwmapi.dll")] public static extern int DwmSetWindowAttribute(IntPtr window, int attribute, ref int value, int size);
[DllImport("dwmapi.dll")] public static extern int DwmExtendFrameIntoClientArea(IntPtr window, int[] margins);
'@
        [void][BgiPanel.Native]::SetCurrentProcessExplicitAppUserModelID($Id)
    } catch { }
}

# ---------- texts ----------
$script:langs = @('zh-Hans', 'en')
function Get-DefaultLang([string]$Name) {
    if ($Name -match '^zh') { return 'zh-Hans' }
    return 'en'
}
function T([string]$Key, [hashtable]$Vars = @{}) {
    $s = $script:texts.($script:lang).$Key
    if ($null -eq $s) { return $Key }
    foreach ($k in $Vars.Keys) { $s = $s.Replace("{$k}", [string]$Vars[$k]) }
    return $s
}

# ---------- look ----------
# Same theme as BetterGI: dark or light, with or without the see-through background (Mica), as chosen there; it starts out dark with Mica.
# Only read, never written. Numbers: DarkNone, DarkMica, DarkAcrylic, LightNone, LightMica, LightAcrylic
function Get-Theme {
    if ($env:BGI_MCP_THEME) { return $(if ($env:BGI_MCP_THEME -eq 'dark') { 0 } else { 3 }) } # for screenshots and tests
    try {
        $file = New-Object IO.FileStream (Join-Path $PSScriptRoot '..\..\User\config.json'), 'Open', 'Read', 'ReadWrite, Delete'
        try { $text = (New-Object IO.StreamReader $file).ReadToEnd() } finally { $file.Close() }
        if ($text -match '"currentThemeType"\s*:\s*([0-5])\b') { return [int]$Matches[1] }
    } catch { }
    return 1
}
$script:theme = Get-Theme
$script:dark = $script:theme -lt 3
# Files and scripts have light colors only. panel-dark.json maps each to its dark one; the installer uses the same file
$script:colorMap = @{}
if ($script:dark) { ([IO.File]::ReadAllText((Join-Path $PSScriptRoot 'panel-dark.json'), [Text.Encoding]::UTF8) | ConvertFrom-Json).PSObject.Properties | ForEach-Object { $script:colorMap[$_.Name] = $_.Value } }
# Accent color picked in Windows, in the shade BetterGI takes: the second lighter one when dark, the first darker one when light
if (-not $env:BGI_MCP_THEME) {
    try {
        $p = (Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\Accent' -ErrorAction Stop).AccentPalette # light 3, 2, 1, accent, dark 1, 2, 3; 4 bytes each
        $i = $(if ($script:dark) { 4 } else { 16 })
        $accent = '#{0:X2}{1:X2}{2:X2}' -f $p[$i], $p[$i + 1], $p[$i + 2]
        $onAccent = $(if ($script:dark -and ($p[4..6] | Measure-Object -Maximum).Maximum -gt 204) { '#FF000000' } else { '#FFFFFFFF' })
        $script:colorMap['#0067C0'] = $accent; $script:colorMap['#FFFFFFFF'] = $onAccent
    } catch { }
}
function Convert-Color([string]$Text) {
    return [regex]::Replace($Text, '#([0-9A-F]{8}|[0-9A-F]{6})\b', { param($m) $c = $script:colorMap[$m.Value]; if ($c) { $c } else { $m.Value } })
}
# Common styles are in panel-styles.xaml (the installer uses the same file) and replace the marker comment
function Read-Xaml([string]$Path) {
    $styles = [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'panel-styles.xaml'), [Text.Encoding]::UTF8)
    return Convert-Color ([IO.File]::ReadAllText($Path, [Text.Encoding]::UTF8).Replace('<!-- panel-styles.xaml -->', $styles))
}
function Set-WindowLook {
    $window.Add_SourceInitialized({
        try {
            $h = (New-Object Windows.Interop.WindowInteropHelper $window).Handle
            $on = [int]$script:dark; [void][BgiPanel.Native]::DwmSetWindowAttribute($h, 20, [ref]$on, 4) # dark title bar
            $back = $(if ($script:dark) { 0x202020 } else { 0xF3F3F3 }); [void][BgiPanel.Native]::DwmSetWindowAttribute($h, 35, [ref]$back, 4) # title bar in the window color; Windows 10 ignores it
            # Mica needs Windows 11 22H2, like in BetterGI. Without it the plain background stays
            if (@(0, 3) -contains $script:theme -or [Environment]::OSVersion.Version.Build -lt 22523) { return }
            $mica = 2; $auto = -1
            if ([BgiPanel.Native]::DwmSetWindowAttribute($h, 38, [ref]$mica, 4) -ne 0 -or [BgiPanel.Native]::DwmExtendFrameIntoClientArea($h, @(-1, -1, -1, -1)) -ne 0) { return }
            [void][BgiPanel.Native]::DwmSetWindowAttribute($h, 35, [ref]$auto, 4)
            [Windows.Interop.HwndSource]::FromHwnd($h).CompositionTarget.BackgroundColor = [Windows.Media.Colors]::Transparent
            $window.Background = [Windows.Media.Brushes]::Transparent
        } catch { }
    })
    try {
        $ico = New-Object IO.MemoryStream (, [IO.File]::ReadAllBytes((Join-Path $PSScriptRoot 'panel.ico')))
        $window.Icon = [Windows.Media.Imaging.BitmapFrame]::Create($ico, 'None', 'OnLoad')
    } catch { }
}
function Get-Brush([string]$Hex) { (New-Object Windows.Media.BrushConverter).ConvertFromString((Convert-Color $Hex)) }

# ---------- running the .mjs without blocking the window ----------
function ConvertTo-Arg([string]$s) {
    if ($s -ne '' -and $s -notmatch '[\s"]') { return $s }
    $r = [regex]::Replace($s, '(\\*)"', '$1$1\"')
    $r = [regex]::Replace($r, '(\\+)$', '$1$1')
    return '"' + $r + '"'
}
$script:jobs = New-Object Collections.ArrayList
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
        # Let go of it now, a window can stay open for days. stderr may still be open when something it started keeps running: that reader ends by itself
        $job.Proc.StandardOutput.Dispose()
        if (-not $job.Err) { $job.Proc.StandardError.Dispose() }
        $job.Proc.Dispose()
        $result = $null
        try { $result = $job.Out.Result | ConvertFrom-Json } catch { }
        if ($null -eq $result) { $result = [pscustomobject]@{ error = [pscustomobject]@{ code = 'NO_RESULT'; message = '' } } }
        & $job.Then $result $job.Ctx
    }
}

function Set-Status([string]$Text, [string]$Kind = 'info') {
    $ui.Status.Text = $Text
    $ui.Status.Foreground = Get-Brush $(switch ($Kind) { 'ok' { '#0F7B0F' } 'bad' { '#C42B1C' } default { '#9E000000' } })
}

# ---------- questions (shown inside the window) ----------
$script:askActions = @()
# Esc answers an open question with its cancel button
function Invoke-Escape($Event) {
    if ($Event.Key -ne 'Escape' -or $ui.Overlay.Visibility -ne 'Visible' -or -not $script:askCancel) { return }
    $Event.Handled = $true
    $script:askCancel.RaiseEvent((New-Object Windows.RoutedEventArgs ([Windows.Controls.Primitives.ButtonBase]::ClickEvent)))
}
# $Buttons: @(text, style, scriptblock), ... ; the scriptblock gets ($ctx, $typedText)
function Show-Ask([string]$Title, [string]$Text, $Ctx, [object[]]$Buttons, $InputText = $null) {
    $ui.AskTitle.Text = $Title
    $ui.AskText.Text = $Text
    $ui.AskInput.Visibility = $(if ($null -eq $InputText) { 'Collapsed' } else { 'Visible' })
    $ui.AskInput.Text = [string]$InputText
    $ui.AskButtons.Children.Clear()
    $script:askActions = $Buttons
    $script:askCtx = $Ctx
    $script:askCancel = $null
    if (-not $script:escReady) { $script:escReady = $true; $window.Add_PreviewKeyDown({ Invoke-Escape $_ }) }
    for ($i = 0; $i -lt $Buttons.Count; $i++) {
        $b = New-Object Windows.Controls.Button
        $b.Content = $Buttons[$i][0]
        $b.Style = $window.FindResource($Buttons[$i][1])
        $b.Margin = '8,8,0,0'
        $b.MinWidth = 84
        $b.Tag = $i
        # not IsCancel: in a ShowDialog window that also closes the whole window
        if ($null -eq $Buttons[$i][2]) { $script:askCancel = $b }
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
