# Windows helper for the BetterGI MCP server. Prints exactly one JSON line per action.
# serve: stay open and answer one JSON request per line on stdin, until stdin closes (see ps.mjs).
# ASCII only: Windows PowerShell 5.1 misreads UTF-8 scripts without a BOM. Node escapes non-ASCII in stdin as \uXXXX.
param(
    [Parameter(Mandatory)][ValidateSet('procs', 'shot', 'stop', 'serve')][string] $Action,
    [ValidateSet('game', 'bettergi')][string] $Target = 'game',
    [int] $MaxWidth = 1280,
    [string] $Exe,
    [string] $Targets
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false

function Write-Result($Object) { [Console]::Out.WriteLine(($Object | ConvertTo-Json -Depth 5 -Compress)) }

# Each type is compiled only when it is needed: compiling starts csc.exe.
$ProcessApi = @'
using System; using System.Text; using System.Runtime.InteropServices;
public static class BgiProcess {
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageNameW(IntPtr h, uint flags, StringBuilder s, ref uint n);
  [DllImport("kernel32.dll")] static extern bool GetProcessTimes(IntPtr h, out long created, out long exited, out long kernel, out long user);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);

  // PROCESS_QUERY_LIMITED_INFORMATION also works on elevated processes of the same user.
  public static string Info(int pid, out long fileTime) {
    fileTime = 0;
    IntPtr h = OpenProcess(0x1000, false, pid);
    if (h == IntPtr.Zero) return null;
    try {
      long a, b, c; GetProcessTimes(h, out fileTime, out a, out b, out c);
      var s = new StringBuilder(2048); uint n = 2048;
      return QueryFullProcessImageNameW(h, 0, s, ref n) ? s.ToString() : null;
    } finally { CloseHandle(h); }
  }
}
'@
$CaptureApi = @'
using System; using System.Drawing; using System.Runtime.InteropServices;
public static class BgiWindow {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern IntPtr GetWindowDpiAwarenessContext(IntPtr h);
  [DllImport("user32.dll")] static extern int GetAwarenessFromDpiAwarenessContext(IntPtr c);
  [DllImport("user32.dll")] static extern uint GetDpiForSystem();
  [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr h, IntPtr dc, uint flags);

  // PrintWindow captures the window itself, so other windows on top never leak into the image.
  public static Bitmap Capture(IntPtr hwnd) {
    RECT r;
    if (!GetWindowRect(hwnd, out r) || r.R <= r.L || r.B <= r.T) return null;
    // A DPI-unaware window draws itself at 96 dpi while GetWindowRect reports scaled pixels.
    double k = GetAwarenessFromDpiAwarenessContext(GetWindowDpiAwarenessContext(hwnd)) == 0 ? 96.0 / GetDpiForSystem() : 1.0;
    var bmp = new Bitmap((int)Math.Round((r.R - r.L) * k), (int)Math.Round((r.B - r.T) * k));
    bool ok;
    using (var g = Graphics.FromImage(bmp)) {
      IntPtr dc = g.GetHdc();
      try { ok = PrintWindow(hwnd, dc, 2); } finally { g.ReleaseHdc(dc); }
    }
    if (!ok) { bmp.Dispose(); return null; }
    return bmp;
  }
}
'@

function Get-Targets([string[]] $Names) {
    foreach ($p in @(Get-Process -Name $Names -ErrorAction SilentlyContinue)) {
        if (-not ('BgiProcess' -as [type])) { Add-Type -TypeDefinition $ProcessApi }
        $ticks = [long]0
        $path = [BgiProcess]::Info($p.Id, [ref]$ticks)
        [pscustomobject]@{
            name = $p.ProcessName; pid = $p.Id; path = $path; hwnd = [long]$p.MainWindowHandle
            sessionId = $p.SessionId
            startTicks = [string]$ticks
            startedAt = if ($ticks) { [DateTime]::FromFileTimeUtc($ticks).ToString('o') } else { $null }
        }
    }
}

function Get-Shot([string] $Target, [int] $MaxWidth, [string] $Exe) {
    if (-not ('BgiWindow' -as [type])) {
        Add-Type -AssemblyName System.Drawing
        Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition $CaptureApi
        [void][BgiWindow]::SetProcessDPIAware()
    }
    $found = if ($Target -eq 'game') { Get-Targets @('YuanShen', 'GenshinImpact') }
             else { Get-Targets @('BetterGI') | Where-Object { $_.path -eq $Exe } }
    $w = @($found | Where-Object { $_.hwnd -ne 0 })[0]
    if (-not $w) { throw "No visible window for target '$Target' (not running, or hidden in the tray)." }
    if ([BgiWindow]::IsIconic([IntPtr]$w.hwnd)) { throw "The '$Target' window is minimized; restore it first." }
    $bmp = [BgiWindow]::Capture([IntPtr]$w.hwnd)
    if (-not $bmp) { throw "Windows refused to capture the '$Target' window." }
    try {
        # A uniform image means the window did not render into the capture.
        $first = $bmp.GetPixel(0, 0).ToArgb(); $blank = $true
        for ($i = 1; $i -lt 40 -and $blank; $i++) { for ($j = 1; $j -lt 40; $j++) {
            if ($bmp.GetPixel([int]($bmp.Width * $i / 40), [int]($bmp.Height * $j / 40)).ToArgb() -ne $first) { $blank = $false; break }
        } }
        $scale = [Math]::Min(1.0, $MaxWidth / $bmp.Width)
        $small = New-Object System.Drawing.Bitmap $bmp, ([int]($bmp.Width * $scale)), ([int]($bmp.Height * $scale))
        $ms = New-Object System.IO.MemoryStream
        try {
            $small.Save($ms, [System.Drawing.Imaging.ImageFormat]::Jpeg)
            return @{ pid = $w.pid; width = $small.Width; height = $small.Height; windowWidth = $bmp.Width; windowHeight = $bmp.Height
                      blank = $blank; mimeType = 'image/jpeg'; data = [Convert]::ToBase64String($ms.ToArray()) }
        } finally { $small.Dispose(); $ms.Dispose() }
    } finally { $bmp.Dispose() }
}

# The elevated command is passed inline: no script file on disk that another program could swap.
# Each target is re-verified by PID + creation time + path before it is touched.
function Stop-Elevated([string] $Exe, [string] $Targets) {
    if ($Targets -notmatch '^\d+:\d+(,\d+:\d+)*$') { throw 'Bad -Targets.' }
    $quotedExe = $Exe.Replace("'", "''")
    $inner = @"
`$env:PSModulePath = `$PSHOME + '\Modules'
`$bad = 0
foreach (`$t in '$Targets'.Split(',')) {
  `$id, `$ticks = `$t.Split(':')
  `$p = Get-Process -Id `$id -ErrorAction SilentlyContinue
  if (-not `$p) { continue }
  if (`$p.Path -ne '$quotedExe' -or `$p.StartTime.ToFileTimeUtc() -ne [long]`$ticks) { `$bad = 3; continue }
  if (`$p.CloseMainWindow() -and `$p.WaitForExit(5000)) { continue }
  try { `$p.Kill() } catch {}
  if (-not `$p.WaitForExit(5000)) { `$bad = 4 }
}
exit `$bad
"@
    $encoded = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($inner))
    $ps = Join-Path $PSHOME 'powershell.exe'
    try {
        $worker = Start-Process -FilePath $ps -ArgumentList "-NoProfile -NonInteractive -EncodedCommand $encoded" -Verb RunAs -WindowStyle Hidden -PassThru
    } catch { return @{ outcome = 'declined' } }
    $worker.WaitForExit()
    return @{ outcome = 'ran'; exitCode = $worker.ExitCode }
}

function Invoke-Action([string] $Name, $In) {
    try {
        switch ($Name) {
            'procs' { return @{ sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value; processes = @(Get-Targets @('BetterGI', 'YuanShen', 'GenshinImpact')) } }
            'shot' { return Get-Shot $In.target $In.maxWidth $In.exe }
            'stop' { return Stop-Elevated $In.exe $In.targets }
            default { throw "Unknown action '$Name'." }
        }
    } catch { return @{ error = $_.Exception.Message } }
}

if ($Action -eq 'serve') {
    while ($null -ne ($line = [Console]::In.ReadLine())) {
        $request = $line | ConvertFrom-Json
        $result = Invoke-Action $request.action $request.input
        $result.id = $request.id
        Write-Result $result
    }
} else {
    Write-Result (Invoke-Action $Action @{ target = $Target; maxWidth = $MaxWidth; exe = $Exe; targets = $Targets })
}
