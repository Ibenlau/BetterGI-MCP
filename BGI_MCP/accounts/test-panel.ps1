# Drives the real panel window (off screen) against test-panel-cli.mjs. Called by test.mjs; by hand:
#   powershell -NoProfile -ExecutionPolicy Bypass -STA -File test-panel.ps1 -Node node -Dir <empty folder> [-Shots <folder for PNGs>]
# ASCII only, see panel.ps1. Never touches the registry, the game or the saved accounts.
param([Parameter(Mandatory)][string]$Node, [Parameter(Mandatory)][string]$Dir, [string]$Shots, [string]$ShotLang = 'zh-Hans')
$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
$fake = Join-Path $Dir 'cli with space.mjs'
[void][IO.Directory]::CreateDirectory($Dir)
Copy-Item -LiteralPath (Join-Path $here 'test-panel-cli.mjs') -Destination $fake
if ($Shots) { [void][IO.Directory]::CreateDirectory($Shots) }

function Set-State([hashtable]$Change) {
    $st = @{
        running = $false; current = 'a'; entered = $true
        accounts = @(
            @{ id = 'a'; alias = 'Alpha'; uid = '100000001'; game_biz = 'hk4e_cn'; status = 'active'; last_switched_at = '2026-12-18T08:07:40.283Z' },
            @{ id = 'b'; alias = 'Beta'; uid = '100000002'; game_biz = 'hk4e_cn'; status = 'active'; last_switched_at = '2026-12-17T10:10:47.331Z' },
            @{ id = 'c'; alias = 'A rather long account name that has to be cut off'; uid = '100000003'; game_biz = 'hk4e_cn'; status = 'expired' })
    }
    foreach ($k in $Change.Keys) { $st[$k] = $Change[$k] }
    [IO.File]::WriteAllText((Join-Path $Dir 'state.json'), ($st | ConvertTo-Json -Depth 5), (New-Object Text.UTF8Encoding $false))
    Remove-Item -LiteralPath (Join-Path $Dir 'calls.log'), (Join-Path $Dir 'entered') -ErrorAction SilentlyContinue
}
# The leading comma keeps it an array even with one call
function Get-Calls { $f = Join-Path $Dir 'calls.log'; $all = @(); if (Test-Path -LiteralPath $f) { $all = @([IO.File]::ReadAllLines($f, [Text.Encoding]::UTF8) | Where-Object { $_ -notmatch '"overview"|"uac-free","(status|plan)"|"attach"|"unsaved"\]' }) }; return , $all }

function Assert-First {
    if ($script:pref.game -ne 'hk4e_global') { throw 'nothing saved yet: the first tab has to be the one open' }
    $script:pref.game = 'hk4e_cn' # the fake accounts are there
}
Set-State @{}
. (Join-Path $here 'panel.ps1') -Node $Node -Cli $fake -Lang $ShotLang -NoShow
Assert-First
function Get-OpenGames { $st = [IO.File]::ReadAllText((Join-Path $Dir 'state.json')) | ConvertFrom-Json; if ($st.running) { $script:pref.game }; if ($st.other) { $st.other } } # not the real game

function Wait-Until([string]$What, [scriptblock]$Cond, [int]$Seconds = 20) {
    $sw = [Diagnostics.Stopwatch]::StartNew()
    while (-not (& $Cond)) {
        if ($sw.Elapsed.TotalSeconds -gt $Seconds) { throw "timed out: $What (status: $($ui.Status.Text))" }
        $frame = New-Object Windows.Threading.DispatcherFrame
        $t = New-Object Windows.Threading.DispatcherTimer
        $t.Interval = [TimeSpan]::FromMilliseconds(30)
        $t.Tag = $frame
        $t.Add_Tick({ $this.Stop(); $this.Tag.Continue = $false })
        $t.Start()
        [Windows.Threading.Dispatcher]::PushFrame($frame)
    }
}
function Wait-Idle([string]$What) { Wait-Until $What { -not $script:busy -and -not $script:jobs.Count } }
function Assert([bool]$Ok, [string]$What) { if (-not $Ok) { throw "failed: $What (status: $($ui.Status.Text); calls: $((Get-Calls) -join ' '))" } }
function Click($Button) {
    Assert ($null -ne $Button -and $Button.IsEnabled) 'button can be clicked'
    $Button.RaiseEvent((New-Object Windows.RoutedEventArgs ([Windows.Controls.Primitives.ButtonBase]::ClickEvent)))
}
function Get-Go([int]$i) { $ui.List.Children[$i].FindName('Go') }
function Click-Menu([int]$Card, [int]$Item) {
    $m = $ui.List.Children[$Card].FindName('More').ContextMenu.Items[$Item]
    $m.RaiseEvent((New-Object Windows.RoutedEventArgs ([Windows.Controls.MenuItem]::ClickEvent)))
}
function Click-Answer([int]$i) { Click $ui.AskButtons.Children[$i] }
function Test-Asking { $ui.Overlay.Visibility -eq 'Visible' }
function Reset-To([hashtable]$Change) { Set-State $Change; Update-List; Update-Uac; Wait-Idle 'reload' }
function Save-Shot([string]$Name, $c = $window.Content) {
    if (-not $Shots) { return }
    $c.UpdateLayout()
    $w = [int]$c.ActualWidth; $h = [int]$c.ActualHeight
    $v = New-Object Windows.Media.DrawingVisual
    $d = $v.RenderOpen()
    $r = New-Object Windows.Rect 0, 0, $w, $h
    $d.DrawRectangle($window.Background, $null, $r)
    $d.DrawRectangle((New-Object Windows.Media.VisualBrush $c), $null, $r)
    $d.Close()
    $bmp = New-Object Windows.Media.Imaging.RenderTargetBitmap ($w * 2), ($h * 2), 192, 192, ([Windows.Media.PixelFormats]::Pbgra32)
    $bmp.Render($v)
    $enc = New-Object Windows.Media.Imaging.PngBitmapEncoder
    $enc.Frames.Add([Windows.Media.Imaging.BitmapFrame]::Create($bmp))
    $fs = [IO.File]::Create((Join-Path $Shots "$Name.png"))
    $enc.Save($fs); $fs.Close()
}

$window.WindowStartupLocation = 'Manual'
$window.Left = -6000; $window.Top = 0
$window.ShowInTaskbar = $false
$window.ShowActivated = $false
$window.Show()
try {
    Wait-Until 'first load' { $null -ne $script:data }
    Wait-Idle 'first load'

    # list: current account first in line is marked, game closed
    Assert ($ui.List.Children.Count -eq 3) 'three cards'
    Assert ($ui.List.Children[0].FindName('BadgeText').Text -eq (T 'current')) 'current badge'
    Assert ((Get-Go 0).Content -eq (T 'start') -and (Get-Go 1).Content -eq (T 'switch')) 'button texts'
    Save-Shot '1-list'
    Write-Output 'PASS list'

    # opened a second time: no second window, the first one comes back
    Assert ($null -ne $window.Icon -and $window.Icon.Decoder.Frames.Count -ge 5) 'own icon in several sizes'
    Assert (Enter-Single) 'first one is the window'
    $window.WindowState = 'Minimized'
    $second = Start-Process powershell.exe -PassThru -WindowStyle Hidden -ArgumentList ('-NoProfile -ExecutionPolicy Bypass -STA -File "{0}" -Node "{1}" -Cli "{2}"' -f (Join-Path $here 'panel.ps1'), $Node, $fake)
    [void]$second.Handle
    try {
        Wait-Until 'second one ends by itself' { $second.HasExited }
        Assert ($second.ExitCode -eq 0) 'second one ends normally'
        Wait-Until 'first one is restored' { $window.WindowState -eq 'Normal' }
    } finally { if (-not $second.HasExited) { $second.Kill() } }
    Wait-Idle 'restored'
    Write-Output 'PASS single window'

    # game closed: one click switches, no question
    Click (Get-Go 1); Wait-Idle 'switch'
    Assert ((Get-Calls) -join '|' -eq '["switch","b","--launch","--game","hk4e_cn"]') 'switch command'
    Assert ($ui.Status.Text -eq (T 'done.switched' @{ name = 'Beta' })) 'switched message'
    Assert ((Get-Go 1).Content -eq (T 'inUse') -and -not (Get-Go 1).IsEnabled) 'in use right after switching (not_entered)'
    Save-Shot '2-switched'
    Write-Output 'PASS switch'

    # an open BetterGI is told to connect; when the user stopped it there, nothing is said
    $said = T 'done.switched' @{ name = 'Beta' }
    foreach ($case in @(@{ attached = $true }, 'bgiOn'), @(@{ attached = $false; code = 'attach_failed' }, 'bgiOff'), @(@{ attached = $false; code = 'stopped_by_user' }, '')) {
        Reset-To @{ attach = $case[0] }
        Click (Get-Go 1); Wait-Idle 'switch, then connect'
        Assert ($ui.Status.Text -eq ($said + $(if ($case[1]) { T $case[1] }))) "BetterGI: $($case[1])"
    }
    Reset-To @{ attach = @{ attached = $true }; noLaunch = $true }
    Click (Get-Go 1); Wait-Idle 'no launch'
    Assert (-not ([IO.File]::ReadAllText((Join-Path $Dir 'calls.log')) -match '"attach"')) 'game not started: BetterGI is left alone'
    Reset-To @{ uacStale = $true }
    Click (Get-Go 1); Wait-Idle 'switch with a changed signature'
    Assert ($ui.Status.Text -eq ($said + (T 'uacAgain'))) 'told to turn no-UAC on again'
    Save-Shot '14-uac-again'
    Write-Output 'PASS connect BetterGI'

    # game open: asks first; cancel does nothing; yes closes the game
    Reset-To @{ running = $true }
    Click (Get-Go 1)
    Assert (Test-Asking) 'asks before closing the game'
    Save-Shot '3-close-question'
    Click-Answer 0
    Assert (-not (Test-Asking) -and (Get-Calls).Count -eq 0) 'cancel does nothing'
    Click (Get-Go 1); Click-Answer 1; Wait-Idle 'forced switch'
    Assert ((Get-Calls) -join '|' -eq '["switch","b","--launch","--game","hk4e_cn","--force-close"]') 'force-close only after yes'
    Write-Output 'PASS close question'

    # the other region is open: only one game at a time, so even starting the current account asks first
    Reset-To @{ other = 'hk4e_global' }
    Assert ($ui.Status.Text -eq (T 'gameOther' @{ region = (T 'global') })) 'says the other region is open'
    foreach ($i in 0, 1) {
        Click (Get-Go $i)
        Assert ((Test-Asking) -and $ui.AskText.Text.StartsWith((T 'closeTextOther' @{ region = (T 'global') }))) 'asks before closing the other region'
        if ($i -eq 0) { Save-Shot '13-other-region' }
        Click-Answer 0
    }
    Assert ((Get-Calls).Count -eq 0) 'nothing done before yes'
    Click (Get-Go 0); Click-Answer 1; Wait-Idle 'close the other, then start'
    Assert ((Get-Calls)[0] -match '"--force-close"' -and -not $script:otherOn -and $script:gameOn) 'other closed, this one started'
    Write-Output 'PASS other region open'

    # unsaved login: banner; switching offers discard or save
    Reset-To @{ current = 'unsaved' }
    Assert ($ui.Banner.Visibility -eq 'Visible') 'banner'
    Click (Get-Go 0); Wait-Until 'unsaved question' { Test-Asking }
    Save-Shot '4-unsaved-question'
    $window.UpdateLayout()
    Assert (@($ui.AskButtons.Children | ForEach-Object { $_.TranslatePoint((New-Object Windows.Point 0, 0), $ui.AskButtons).Y } | Select-Object -Unique).Count -eq 1) 'buttons on one line'
    Click-Answer 1; Wait-Idle 'discard'
    Assert ((Get-Calls)[-1] -match '"--discard-unsaved"') 'discard only after choosing it'
    Reset-To @{ current = 'unsaved' }
    Click (Get-Go 0); Wait-Until 'unsaved question' { Test-Asking }
    Click-Answer 2
    Click-Answer 1
    Assert (Test-Asking) 'a name is required'
    $ui.AskInput.Text = 'My "main" \'
    Click-Answer 1; Wait-Idle 'save, then switch'
    $calls = Get-Calls
    Assert ((($calls[-2] | ConvertFrom-Json)[2]) -eq 'My "main" \') 'name with quotes and backslash arrives intact'
    Assert ($calls[-1] -match '^\["switch","a"' -and $calls[-1] -notmatch 'discard') 'goes on switching after saving'
    Write-Output 'PASS unsaved login'

    # adding: progress shown, done when the user is in the game
    Reset-To @{}
    Click $ui.AddBtn
    $ui.AskInput.Text = 'Gamma'
    Save-Shot '5-add'
    Click-Answer 1
    Wait-Until 'waiting stage' { $ui.Status.Text -eq (T 'stage.waiting') }
    Assert (-not $ui.List.IsEnabled) 'nothing else can be started meanwhile'
    $window.Close()
    Assert ($window.IsVisible -and $ui.Status.Text -eq (T 'stillBusy')) 'first close only warns'
    $ui.Status.Text = T 'stage.waiting'
    Save-Shot '6-waiting'
    [IO.File]::WriteAllText((Join-Path $Dir 'entered'), '')
    Wait-Idle 'added'
    Assert ($ui.List.Children.Count -eq 4 -and $ui.Status.Text -eq (T 'done.added' @{ name = 'Gamma' })) 'added'
    Write-Output 'PASS add'

    # signing in again with the wrong account
    Reset-To @{ wrongUid = '100000002' }
    [IO.File]::WriteAllText((Join-Path $Dir 'entered'), '')
    Click-Menu 2 1; Click-Answer 1; Wait-Idle 'wrong account'
    Assert ((Get-Calls)[0] -match '"--update","c"') 'relogin command'
    Assert ($ui.Status.Text -eq (T 'err.UID_MISMATCH' @{ uid = '100000002' })) 'says which account was signed in'
    Write-Output 'PASS wrong account'

    # rename, delete
    Reset-To @{}
    Click-Menu 1 0; $ui.AskInput.Text = 'Beta 2'; Click-Answer 1; Wait-Idle 'rename'
    Assert ($ui.List.Children[1].FindName('Alias').Text -eq 'Beta 2') 'renamed'
    Click-Menu 1 2
    Assert (-not $ui.AskButtons.Children[1].IsDefault -and [Windows.Input.FocusManager]::GetFocusedElement($window) -eq $ui.AskButtons.Children[0]) 'Enter does not delete'
    Save-Shot '7-delete-question'
    Assert (-not @($ui.AskButtons.Children | Where-Object { $_.IsCancel }).Count) 'cancel does not close the window'
    $esc = New-Object Windows.Input.KeyEventArgs ([Windows.Input.Keyboard]::PrimaryDevice), ([Windows.PresentationSource]::FromVisual($window)), 0, 'Escape'
    $esc.RoutedEvent = [Windows.Input.Keyboard]::PreviewKeyDownEvent
    $window.RaiseEvent($esc)
    Assert ($ui.Overlay.Visibility -eq 'Collapsed' -and $ui.Main.IsEnabled) 'Esc cancels'
    Assert ((Get-Calls)[-1] -notmatch 'remove') 'cancel keeps it'
    Click-Menu 1 2; Click-Answer 1; Wait-Idle 'delete'
    Assert ($ui.List.Children.Count -eq 2) 'deleted'
    Write-Output 'PASS rename and delete'

    # errors stay readable; switched but the game did not start
    Reset-To @{ noLaunch = $true }
    Click (Get-Go 1); Wait-Idle 'no launch'
    Assert ($ui.Status.Text -eq (T 'done.noLaunch' @{ name = 'Beta'; why = (T 'err.LAUNCH_CANCELLED') })) 'says the game did not start'
    Reset-To @{ accounts = @() ; current = $null }
    Assert ($ui.List.Children.Count -eq 1) 'empty text'
    Save-Shot '8-empty'
    Write-Output 'PASS errors and empty list'

    # no-UAC mode: shows which game, changes nothing until agreed, then the hints to click Yes are gone
    Reset-To @{ running = $true; denyUac = $true }
    Assert ($ui.UacRow.Visibility -eq 'Visible' -and $ui.UacText.Text -eq (T 'uacOff')) 'off by default'
    Click $ui.UacBtn; Wait-Until 'no-UAC question' { Test-Asking }
    Assert ($ui.AskText.Text.Contains((T 'gameName' @{ region = (T 'cn') })) -and -not $ui.AskText.Text.Contains('.exe')) 'names the game, not a path'
    Save-Shot '11-uac-question'
    Click-Answer 0
    Assert ((Get-Calls).Count -eq 0) 'cancel changes nothing'
    Click $ui.UacBtn; Wait-Until 'no-UAC question' { Test-Asking }; Click-Answer 1; Wait-Idle 'denied'
    Assert ($ui.Status.Text -eq (T 'err.UAC_CANCELLED') -and -not (Test-NoUac)) 'prompt cancelled: still off'
    Reset-To @{ running = $true }
    Click (Get-Go 1); Assert ($ui.AskText.Text.Contains((T 'uacHint').Trim())) 'tells to click Yes'; Click-Answer 0
    Click $ui.UacBtn; Wait-Until 'no-UAC question' { Test-Asking }; Click-Answer 1; Wait-Idle 'on'
    Assert ((Get-Calls) -join '|' -eq '["uac-free","on"]' -and $ui.UacText.Text -eq (T 'uacOn')) 'on'
    Click (Get-Go 1); Assert (-not $ui.AskText.Text.Contains((T 'uacHint').Trim())) 'no such hint any more'; Click-Answer 0
    Save-Shot '12-uac-on'
    Click $ui.UacBtn; Click-Answer 1; Wait-Idle 'off'
    Assert ((Get-Calls)[-1] -eq '["uac-free","off"]' -and $ui.UacText.Text -eq (T 'uacOff')) 'off again'
    Write-Output 'PASS no-UAC'

    # first time: offers the accounts signed in now, once; nothing is saved without the click
    $cn = @{ game_biz = 'hk4e_cn'; uid = '100000007' }; $gl = @{ game_biz = 'hk4e_global'; uid = '800000001' }
    Assert (-not (Read-Pref).askedSave) 'nobody signed in so far: not asked, will look again next time'
    $script:lookedUnsaved = $false
    Reset-To @{ found = @($cn, $gl) }
    Assert ((Test-Asking) -and $ui.AskText.Text.Contains("$(T 'cn')  UID 100000007`n$(T 'global')  UID 800000001")) 'says which accounts'
    Save-Shot '16-found'
    Assert ((Get-Calls).Count -eq 0) 'nothing saved before yes'
    Click-Answer 0
    Assert ((Get-Calls).Count -eq 0 -and (Read-Pref).askedSave) 'not now: nothing saved'
    $script:lookedUnsaved = $false
    Reset-To @{ found = @($cn) }
    Assert (-not (Test-Asking)) 'asked only once'
    $script:pref.askedSave = $false
    Reset-To @{ found = @($cn, $gl) }; Click-Answer 1; Wait-Idle 'save both'
    Assert ((Get-Calls) -join '|' -eq '["save-unsaved","hk4e_cn:100000007","hk4e_global:800000001"]') 'one call for both'
    Assert ($ui.Status.Text -eq (T 'done.found' @{ names = 'UID 100000007, UID 800000001' }) -and $ui.List.Children.Count -eq 4) 'both saved'
    $script:lookedUnsaved = $false; $script:pref.askedSave = $false
    Reset-To @{ found = @($gl) }; Click-Answer 1; Wait-Idle 'save one'
    Assert ($script:pref.game -eq 'hk4e_global' -and $ui.List.Children.Count -eq 1) 'opens the region of the saved account'
    $script:pref.game = 'hk4e_cn'; $script:lookedUnsaved = $false; $script:pref.askedSave = $false
    Reset-To @{ found = @($cn); foundGone = $true }; Click-Answer 1; Wait-Idle 'account changed meanwhile'
    Assert ($ui.Status.Text -eq (T 'done.foundNone')) 'says nothing was saved'
    Write-Output 'PASS save what is signed in'

    # region and language are remembered
    Reset-To @{}
    Assert ($ui.TabGlobal.TranslatePoint((New-Object Windows.Point 0, 0), $window).Y -lt $ui.TabCn.TranslatePoint((New-Object Windows.Point 0, 0), $window).Y) 'HoYoverse comes first'
    Click $ui.TabGlobal; Wait-Idle 'global'
    $ui.LangBox.SelectedIndex = 2
    $p = [IO.File]::ReadAllText($script:prefFile) | ConvertFrom-Json
    Assert ($p.lang -eq 'en' -and $p.game -eq 'hk4e_global' -and $window.Title -eq $script:texts.en.title) 'choices saved'
    Assert ($ui.TabGlobal.IsChecked -and -not $ui.TabCn.IsChecked) 'the open region is marked'
    $again = Read-Pref
    Assert ($again.lang -eq 'en' -and $again.game -eq 'hk4e_global') 'first tab is opened again next time'
    # HoYoverse keeps the sign-ins: its own steps, and another account entering first is only a hint
    $ui.LangBox.SelectedIndex = 0
    Reset-To @{}
    Click $ui.AddBtn
    Assert ($ui.AskText.Text -eq (T 'addTextKeep')) 'HoYoverse steps for adding'
    $ui.AskInput.Text = 'Delta'
    Save-Shot '17-add-hoyoverse'
    Click-Answer 1
    Wait-Until 'another account entered' { $ui.Status.Text -eq (T 'stage.waitingOther') }
    Assert (-not $ui.List.IsEnabled) 'still waiting'
    Save-Shot '18-other-account'
    [IO.File]::WriteAllText((Join-Path $Dir 'entered'), '')
    Wait-Idle 'added'
    Assert ($ui.Status.Text -eq (T 'done.added' @{ name = 'Delta' })) 'added after the right account entered'
    Write-Output 'PASS add, HoYoverse'
    Click $ui.TabCn; Wait-Idle 'cn'
    Assert ((Read-Pref).game -eq 'hk4e_cn') 'second tab is opened again next time'
    if ($Shots) {
        $ui.LangBox.IsDropDownOpen = $true
        $popup = $ui.LangBox.Template.FindName('PART_Popup', $ui.LangBox)
        Wait-Until 'language list' { $popup.Child.ActualHeight -gt 50 }
        Save-Shot '14-language-list' $popup.Child
        $ui.LangBox.IsDropDownOpen = $false
        $more = $ui.List.Children[1].FindName('More')
        Click $more
        Wait-Until 'menu' { $more.ContextMenu.ActualHeight -gt 50 }
        Save-Shot '15-menu' $more.ContextMenu
        $more.ContextMenu.IsOpen = $false
    }
    Save-Shot '9-english'
    $ui.LangBox.SelectedIndex = 3
    Save-Shot '10-japanese'
    Assert ((Get-DefaultLang 'zh-TW') -eq 'zh-Hant' -and (Get-DefaultLang 'zh-CN') -eq 'zh-Hans' -and (Get-DefaultLang 'fr-FR') -eq 'en') 'default language'
    Write-Output 'PASS region and language'
} finally {
    $script:busy = $false
    $window.Close()
}
