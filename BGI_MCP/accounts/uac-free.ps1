# Optional "no UAC prompt" mode for closing and starting the game. Runs elevated (one UAC prompt), started by win-accounts.ps1 'uacfree',
# which passes this whole file as a command: keep it under 10,000 characters.
# Install: for each game, two scheduled tasks under \BetterGI-MCP\ with RunLevel Highest, each doing ONE fixed thing:
#   GameClose-<biz>  close the game exe registered here (matched by full path, current session only)
#   GameStart-<biz>  start the game exe registered here, with the launch arguments registered here
# Nothing is passed in when a task runs: the exe path and arguments are fixed in the task definition at install time.
# Start also checks the exe's Authenticode signature against the certificate recorded at install, so a replaced
# game file is not started elevated. The exe is held open (others may only read) from the check until it has started.
# DLLs next to the exe are not checked, see README.md. Unsigned exes are refused at install.
# The control script lives in %ProgramData%\BetterGI-MCP, writable only by Administrators and SYSTEM (users: read and execute).
# The tasks' security descriptors allow the user to read and run them, not to change them.
# Uninstall removes the Game* tasks and that folder. The normal-rights AccountsRunner task is not touched here.
# Check only validates the game list (no admin needed, changes nothing); used by the tests.
# Exit codes: 0 ok, 2 not elevated, 3 elevated as a different user, 4 invalid input or unsigned exe, 5 failed.
# ASCII only (Windows PowerShell 5.1).
param(
    [Parameter(Mandatory)][ValidateSet('Install', 'Uninstall', 'Check')][string] $Mode,
    [ValidatePattern('^S-1-[0-9-]+$')][string] $UserSid,
    [ValidatePattern('^[A-Za-z0-9+/=]*$')][string] $Games = ''
)
$ErrorActionPreference = 'Stop'
$Root = Join-Path $env:ProgramData 'BetterGI-MCP'
$Folder = '\BetterGI-MCP\'

$ControlScript = @'
# Installed by BetterGI-MCP (no-UAC mode). Runs elevated from a scheduled task. Does one of two fixed things to one fixed exe.
param(
    [Parameter(Mandatory)][ValidateSet('Close', 'Start')][string] $Action,
    [Parameter(Mandatory)][ValidatePattern('^[A-Za-z0-9_]+$')][string] $Process,
    [Parameter(Mandatory)][string] $Exe,
    [string] $GameArgs = '',
    [ValidatePattern('^[0-9A-F]{40}$')][string] $Signer = ''
)
$env:PSModulePath = $PSHOME + '\Modules'
$ErrorActionPreference = 'Stop'
if (-not [IO.Path]::IsPathRooted($Exe) -or -not (Test-Path -LiteralPath $Exe -PathType Leaf) -or ([IO.Path]::GetFileName($Exe) -ine ($Process + '.exe'))) { exit 4 }
$session = [Diagnostics.Process]::GetCurrentProcess().SessionId
function Get-Mine { @(Get-Process -Name $Process -ErrorAction SilentlyContinue | Where-Object { $_.SessionId -eq $session -and $_.Path -and ($_.Path -ieq $Exe) }) }
$method = 'none'
if ($Action -eq 'Close') {
    $procs = Get-Mine
    if ($procs.Count -gt 0) {
        foreach ($p in $procs) { try { [void]$p.CloseMainWindow() } catch {} }
        $deadline = (Get-Date).AddSeconds(15)
        while ((Get-Date) -lt $deadline -and (Get-Mine).Count -gt 0) { Start-Sleep -Milliseconds 500 }
        $left = Get-Mine
        $method = 'graceful'
        if ($left.Count -gt 0) {
            foreach ($p in $left) { try { $p.Kill() } catch {} }
            foreach ($p in $left) { try { [void]$p.WaitForExit(10000) } catch {} }
            $method = 'forced'
        }
    }
} else {
    $method = 'failed'
    $hold = $null
    try {
        # Nobody can write, rename or delete the exe while this is open
        $hold = [IO.File]::Open($Exe, 'Open', 'Read', 'Read')
        $sig = Get-AuthenticodeSignature -LiteralPath $Exe
        if (-not $Signer -or $sig.Status -ne 'Valid' -or $sig.SignerCertificate.Thumbprint -ne $Signer) { $method = 'signature_mismatch' }
        elseif ((Get-Mine).Count -gt 0) { $method = 'already_running' }
        else {
            $start = @{ FilePath = $Exe; WorkingDirectory = (Split-Path -Parent $Exe) }
            if ($GameArgs) { $start.ArgumentList = $GameArgs }
            Start-Process @start
            $method = 'started'
        }
    } catch {} finally { if ($hold) { $hold.Dispose() } }
}
$status = @{ action = $Action; process = $Process; method = $method; at = (Get-Date).ToUniversalTime().ToString('o') } | ConvertTo-Json -Compress
Set-Content -LiteralPath (Join-Path $PSScriptRoot ('status\' + $Action + '-' + $Process + '.json')) -Value $status -Encoding ASCII
'@

function Lock-Task([string] $Name) {
    # Administrators and SYSTEM: full. The user: read and run (FRFX), no write.
    $svc = New-Object -ComObject 'Schedule.Service'
    $svc.Connect()
    $task = $svc.GetFolder($Folder.TrimEnd('\')).GetTask($Name)
    $task.SetSecurityDescriptor('D:P(A;;FA;;;BA)(A;;FA;;;SY)(A;;FRFX;;;' + $UserSid + ')', 0)
}

# Tasks first: if one cannot be removed this throws and the protected folder stays, so nobody else can put a script there
function Remove-Installed {
    $old = @(Get-ScheduledTask -TaskPath $Folder -ErrorAction SilentlyContinue | Where-Object { $_.TaskName -like 'Game*' })
    foreach ($t in $old) { Unregister-ScheduledTask -TaskPath $Folder -TaskName $t.TaskName -Confirm:$false }
    if (Test-Path -LiteralPath $Root) { Remove-Item -LiteralPath $Root -Recurse -Force }
}

$changing = $false
try {
    $me = [Security.Principal.WindowsIdentity]::GetCurrent()
    if ($Mode -ne 'Check' -and -not (New-Object Security.Principal.WindowsPrincipal $me).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { exit 2 }
    # Windows PowerShell 5.1 returns a JSON array as one object: pipe it through to get the elements
    $list = @()
    if ($Games) { $list = @([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($Games)) | ConvertFrom-Json | ForEach-Object { $_ }) }
    if ($Mode -eq 'Check') { $UserSid = $me.User.Value }

    if ($Mode -eq 'Uninstall') { Remove-Installed; exit 0 }

    # Elevated as someone else (e.g. a standard user typed an admin password): the tasks would run as the wrong user.
    if ($me.User.Value -ne $UserSid) { exit 3 }
    if ($list.Count -eq 0) { exit 4 }
    foreach ($g in $list) {
        if ($g.biz -notmatch '^[a-z0-9_]+$' -or $g.process -notmatch '^[A-Za-z0-9_]+$') { exit 4 }
        if (-not [IO.Path]::IsPathRooted($g.exe) -or $g.exe.Contains('"') -or -not (Test-Path -LiteralPath $g.exe -PathType Leaf)) { exit 4 }
        if ([IO.Path]::GetFileName($g.exe) -ine ($g.process + '.exe')) { exit 4 }
        if ([string]$g.args -notmatch '^[A-Za-z0-9 _=.:-]*$') { exit 4 }
        $sig = Get-AuthenticodeSignature -LiteralPath $g.exe
        if ($sig.Status -ne 'Valid') { exit 4 }
        $g | Add-Member -NotePropertyName signer -NotePropertyValue $sig.SignerCertificate.Thumbprint -Force
    }
    if ($Mode -eq 'Check') { exit 0 }

    # Everything is checked: only now replace what was installed before
    $changing = $true
    Remove-Installed

    # Protected folder: owner Administrators, no inheritance; Administrators and SYSTEM full, Users read and execute.
    New-Item -ItemType Directory -Force -Path $Root | Out-Null
    $acl = New-Object Security.AccessControl.DirectorySecurity
    $acl.SetOwner((New-Object Security.Principal.SecurityIdentifier 'S-1-5-32-544'))
    $acl.SetAccessRuleProtection($true, $false)
    $inherit = [Security.AccessControl.InheritanceFlags]'ContainerInherit, ObjectInherit'
    foreach ($rule in @(@('S-1-5-32-544', 'FullControl'), @('S-1-5-18', 'FullControl'), @('S-1-5-32-545', 'ReadAndExecute'))) {
        $sid = New-Object Security.Principal.SecurityIdentifier $rule[0]
        $acl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule $sid, $rule[1], $inherit, 'None', 'Allow'))
    }
    Set-Acl -LiteralPath $Root -AclObject $acl
    New-Item -ItemType Directory -Force -Path (Join-Path $Root 'status') | Out-Null
    $script = Join-Path $Root 'game-control.ps1'
    Set-Content -LiteralPath $script -Value $ControlScript -Encoding ASCII

    # conhost --headless: no console window flashes up
    $conhost = Join-Path $env:SystemRoot 'System32\conhost.exe'
    $ps = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    $principal = New-ScheduledTaskPrincipal -UserId $me.Name -LogonType Interactive -RunLevel Highest
    $settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 3) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
    $info = @{}
    foreach ($g in $list) {
        $common = '--headless "' + $ps + '" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "' + $script + '" -Process ' + $g.process + ' -Exe "' + $g.exe + '"'
        $startArgs = $common + ' -Action Start -Signer ' + $g.signer
        if ($g.args) { $startArgs += ' -GameArgs "' + $g.args + '"' }
        foreach ($pair in @(@(('GameClose-' + $g.biz), ($common + ' -Action Close')), @(('GameStart-' + $g.biz), $startArgs))) {
            $action = New-ScheduledTaskAction -Execute $conhost -Argument $pair[1]
            Register-ScheduledTask -TaskPath $Folder -TaskName $pair[0] -Action $action -Principal $principal -Settings $settings -Description 'BetterGI-MCP no-UAC mode: one fixed action on the registered game exe.' -Force | Out-Null
            Lock-Task $pair[0]
        }
        $info[$g.biz] = @{ process = $g.process; exe = $g.exe; args = [string]$g.args }
    }
    # For display and for deciding whether the tasks fit the current game path. The tasks themselves do not read it.
    $json = @{ games = $info; installed_at = (Get-Date).ToUniversalTime().ToString('o') } | ConvertTo-Json -Depth 4 -Compress
    Set-Content -LiteralPath (Join-Path $Root 'game-control.json') -Value $json -Encoding UTF8
    exit 0
} catch {
    # Do not leave half of it behind
    if ($changing) { try { Remove-Installed } catch {} }
    exit 5
}
