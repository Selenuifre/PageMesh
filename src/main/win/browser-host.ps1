param([switch]$Worker)
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = New-Object Text.UTF8Encoding $false
[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false
if ($Worker) { Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes,WindowsBase }
Add-Type -AssemblyName System.Drawing
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
public static class BrowserHost {
  public delegate bool Visitor(IntPtr h, IntPtr p);
  [DllImport("user32.dll")] static extern bool EnumWindows(Visitor visitor, IntPtr p);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", SetLastError=true)] public static extern IntPtr SetParent(IntPtr child, IntPtr parent);
  [DllImport("user32.dll")] public static extern IntPtr GetParent(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr h, uint flags);
  [DllImport("user32.dll")] public static extern IntPtr GetDesktopWindow();
  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll", SetLastError=true)] public static extern bool PostMessageW(IntPtr h, uint message, IntPtr wParam, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr h, int how);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll", EntryPoint="GetWindowLongPtrW")] public static extern IntPtr GetStyle(IntPtr h, int index);
  [DllImport("user32.dll", EntryPoint="SetWindowLongPtrW")] public static extern IntPtr SetStyle(IntPtr h, int index, IntPtr style);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x,int y,int w,int height,uint flags);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out Rect rect);
  [DllImport("user32.dll")] static extern int GetWindowRgnBox(IntPtr h, out Rect rect);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr h, IntPtr dc, uint flags);
  [DllImport("gdi32.dll")] public static extern IntPtr CreateRectRgn(int left,int top,int right,int bottom);
  [DllImport("gdi32.dll")] public static extern bool DeleteObject(IntPtr region);
  [DllImport("user32.dll")] public static extern int SetWindowRgn(IntPtr h, IntPtr region, bool redraw);
  [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int Left,Top,Right,Bottom; }
  public static uint ProcessId(IntPtr h) { uint pid; GetWindowThreadProcessId(h,out pid); return pid; }
  public static string Capture(IntPtr hwnd, double documentLeft, double documentTop, double documentRight, double documentBottom) {
    Rect window;
    Rect clip;
    if (!IsWindowVisible(hwnd) || !GetWindowRect(hwnd, out window) || GetWindowRgnBox(hwnd, out clip) != 2)
      return null;
    int width = window.Right - window.Left;
    int height = window.Bottom - window.Top;
    if (width < 2 || height < 2 || width > 10000 || height > 10000 || (long)width * height > 36000000)
      return null;
    // Intersect the clipped HWND with the document bounds. Browser chrome must stay outside the image.
    int left = Math.Max(clip.Left, Math.Max(0, (int)Math.Ceiling(documentLeft - window.Left)));
    int top = Math.Max(clip.Top, Math.Max(0, (int)Math.Ceiling(documentTop - window.Top)));
    int right = Math.Min(clip.Right, Math.Min(width, (int)Math.Floor(documentRight - window.Left)));
    int bottom = Math.Min(clip.Bottom, Math.Min(height, (int)Math.Floor(documentBottom - window.Top)));
    if (right - left < 2 || bottom - top < 2) return null;
    using (var bitmap = new Bitmap(width, height, PixelFormat.Format24bppRgb)) {
      using (var graphics = Graphics.FromImage(bitmap)) {
        var dc = graphics.GetHdc();
        try { if (!PrintWindow(hwnd, dc, 2)) return null; }
        finally { graphics.ReleaseHdc(dc); }
      }
      using (var cropped = bitmap.Clone(Rectangle.FromLTRB(left, top, right, bottom), bitmap.PixelFormat))
      using (var buffer = new MemoryStream()) {
        cropped.Save(buffer, ImageFormat.Png);
        return Convert.ToBase64String(buffer.ToArray());
      }
    }
  }
  public static long[] TopLevelWindows(string marker) {
    var result = new List<long>();
    EnumWindows(delegate(IntPtr h,IntPtr p) {
      if (marker != null && marker.Length > 0) {
        if (!IsWindowVisible(h)) return true;
        var title = new StringBuilder(1024);
        GetWindowText(h, title, title.Capacity);
        if (!title.ToString().Contains(marker)) return true;
      }
      result.Add(h.ToInt64());
      return true;
    },IntPtr.Zero);
    return result.ToArray();
  }
}
"@
if ($env:PAGEMESH_BROWSER_TEMP) { $env:TEMP = $env:PAGEMESH_BROWSER_TEMP }
if ($env:PAGEMESH_BROWSER_TMP) { $env:TMP = $env:PAGEMESH_BROWSER_TMP }
[void][BrowserHost]::SetThreadDpiAwarenessContext([IntPtr](-4))
$browserSpecs = [ordered]@{
  edge = @{exe='msedge.exe'; paths=@('Microsoft\Edge\Application\msedge.exe')}
  chrome = @{exe='chrome.exe'; paths=@('Google\Chrome\Application\chrome.exe')}
  brave = @{exe='brave.exe'; paths=@('BraveSoftware\Brave-Browser\Application\brave.exe')}
  vivaldi = @{exe='vivaldi.exe'; paths=@('Vivaldi\Application\vivaldi.exe','Programs\Vivaldi\Application\vivaldi.exe')}
  quark = @{exe='quark.exe'; paths=@('Programs\Quark\quark.exe')}
}

function Resolve-Browser([string]$id) {
  $spec = $browserSpecs[$id]
  if (-not $spec) { return $null }
  $candidates = @()
  foreach ($hive in @('HKCU:', 'HKLM:')) {
    $key = Get-Item -LiteralPath "$hive\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\$($spec.exe)" -ErrorAction SilentlyContinue
    if ($key) { $candidates += [Environment]::ExpandEnvironmentVariables([string]$key.GetValue('')).Trim('"') }
  }
  foreach ($root in @($env:ProgramFiles, ${env:ProgramFiles(x86)}, $env:LOCALAPPDATA)) {
    if (-not $root) { continue }
    foreach ($path in $spec.paths) { $candidates += Join-Path $root $path }
  }
  foreach ($candidate in $candidates) {
    if ($candidate -and [IO.Path]::IsPathRooted($candidate) -and [IO.Path]::GetFileName($candidate) -eq $spec.exe -and
        (Test-Path -LiteralPath $candidate -PathType Leaf -ErrorAction SilentlyContinue)) { return $candidate }
  }
  return $null
}

function Write-Reply($reply) {
  [Console]::WriteLine(($reply | ConvertTo-Json -Depth 8 -Compress))
}

function Get-WindowIdentity([long]$handle) {
  $id = [BrowserHost]::ProcessId([IntPtr]$handle)
  if (-not $id) { return }
  try {
    $process = [Diagnostics.Process]::GetProcessById([int]$id)
    try {
      return @{ handle=[string]$handle; pid=$id; started=[string]$process.StartTime.Ticks; path=$process.MainModule.FileName }
    } finally { $process.Dispose() }
  } catch { return }
}

function Test-WindowIdentity($window) {
  if (-not $window) { return $false }
  $identity = Get-WindowIdentity ([long]$window.handle)
  return $identity -and $identity.pid -eq $window.pid -and $identity.started -eq $window.started -and $identity.path -eq $window.path
}

function Get-DocumentBounds([IntPtr]$handle) {
  $root = [System.Windows.Automation.AutomationElement]::FromHandle($handle)
  $condition = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty,[System.Windows.Automation.ControlType]::Document)
  $document = $root.FindFirst([System.Windows.Automation.TreeScope]::Descendants,$condition)
  if ($document) { return $document.Current.BoundingRectangle }
}

function Fit-Content($request, [IntPtr]$handle) {
  $measure = $null -eq $script:layout -or $script:layout.scale -ne $request.scale
  if ($measure) {
    # The title can appear a little before the browser exposes its document rectangle.
    $rect = New-Object BrowserHost+Rect
    $ready = $false
    for ($retry = 0; $retry -lt 7; $retry++) {
      [void][BrowserHost]::GetWindowRect($handle,[ref]$rect)
      $document = Get-DocumentBounds $handle
      if ($document -and $document.Width -gt 50 -and $document.Height -gt 50) {
        $top = [int][Math]::Round($document.Top - $rect.Top)
        if ($top -ge 0 -and $top -lt 300) { $ready = $true; break }
      }
      Start-Sleep -Milliseconds 100
    }
    if (-not $ready) { throw 'document-bounds' }
    $script:insets = @{
      left=[Math]::Max(0,[int]($document.Left - $rect.Left)); top=$top
      right=[Math]::Max(0,[int]($rect.Right - $document.Right))
      bottom=[Math]::Max(0,[int]($rect.Bottom - $document.Bottom))
    }
  }
  $i = $script:insets
  $w = [int]$request.width; $h = [int]$request.height
  $clip = $measure -or $script:layout.width -ne $w -or $script:layout.height -ne $h
  if ($clip -or $script:layout.x -ne $request.x -or $script:layout.y -ne $request.y) {
    $flags = if ($clip) { 0x14 } else { 0x4015 } # No activate/z-order; position-only updates can be posted.
    if (-not [BrowserHost]::SetWindowPos($handle,[IntPtr]::Zero,([int]$request.x-$i.left),([int]$request.y-$i.top),($w+$i.left+$i.right),($h+$i.top+$i.bottom),$flags)) { throw 'window-position' }
  }
  if ($clip) {
    $region = [BrowserHost]::CreateRectRgn($i.left,$i.top,($i.left+$w),($i.top+$h))
    if ($region -eq [IntPtr]::Zero) { throw 'window-region' }
    if ([BrowserHost]::SetWindowRgn($handle,$region,$true) -eq 0) {
      [void][BrowserHost]::DeleteObject($region)
      throw 'window-region'
    }
  }
  $script:layout = $request
}

function Invoke-Worker {
  $script:layout = $null
  while ($null -ne ($line = [Console]::ReadLine())) {
    $request = $line | ConvertFrom-Json
    $stage = $request.command
    try {
      if ($stage -eq 'launch') {
        $arguments = '--app="' + $request.landing + '"'
        (New-Object -ComObject Shell.Application).ShellExecute($request.path, $arguments, '', 'open', 4)
        Write-Reply @{ ok=$true }
        continue
      }
      if (-not (Test-WindowIdentity $request.window)) {
        Write-Reply @{ ok=$false; stage=$stage; reason='window-closed' }
        continue
      }
      $handle = [IntPtr]([long]$request.window.handle)
      $data = @{}
      switch ($stage) {
        'attach' {
          $parent = [IntPtr]([long]$request.parent)
          if (-not [BrowserHost]::IsWindow($parent)) { throw 'parent-closed' }
          $style = ([long]$request.window.style -band (-bnot 0x80C40000L)) -bor 0x40000000L
          [void][BrowserHost]::SetStyle($handle,-16,[IntPtr]$style)
          [void][BrowserHost]::SetParent($handle,$parent)
          if ([BrowserHost]::GetParent($handle) -ne $parent) { throw 'window-parent' }
          if (-not [BrowserHost]::SetWindowPos($handle,[IntPtr]::Zero,$request.x,$request.y,$request.width,$request.height,0x34)) { throw 'window-position' }
          $stage = 'clip'
          Write-Reply @{ progress=$stage }
          $script:layout = $null
          Fit-Content $request $handle
        }
        'bounds' { Fit-Content $request $handle }
        'capture' {
          $document = Get-DocumentBounds $handle
          if ($document -and -not $document.IsEmpty) {
            $data.png = [BrowserHost]::Capture($handle,$document.Left,$document.Top,$document.Right,$document.Bottom)
          }
          if (-not $data.png) { throw 'capture-unavailable' }
        }
        'detach' {
          [void][BrowserHost]::SetWindowRgn($handle,[IntPtr]::Zero,$false)
          [void][BrowserHost]::SetParent($handle,[IntPtr]::Zero)
          [void][BrowserHost]::SetStyle($handle,-16,[IntPtr]([long]$request.window.style))
          $parent = [BrowserHost]::GetAncestor($handle,1)
          if ($parent -ne [IntPtr]::Zero -and $parent -ne [BrowserHost]::GetDesktopWindow()) { throw 'window-parent' }
          $rect = $request.window.rect
          if (-not [BrowserHost]::SetWindowPos($handle,[IntPtr]::Zero,$rect.x,$rect.y,[Math]::Max(800,$rect.width),[Math]::Max(600,$rect.height),0x74)) { throw 'window-position' }
          [void][BrowserHost]::ShowWindowAsync($handle,9)
          $script:layout = $null
        }
      }
      Write-Reply @{ ok=$true; data=$data }
    } catch {
      $reason = if ($_.Exception.Message -match '^(document-bounds|window-position|window-region|parent-closed|window-parent|capture-unavailable)$') { $_.Exception.Message } else { 'native-call' }
      Write-Reply @{ ok=$false; stage=$stage; reason=$reason }
    }
  }
}

if ($Worker) { Invoke-Worker; exit }

# This process owns deadlines and window identities. Calls which can synchronously
# wait on the browser run in a disposable worker, including UI Automation.
$clock = [Diagnostics.Stopwatch]::StartNew()
$nativeWorker = $null
$workerReply = $null
$current = $null
$window = $null
$shown = $null
$desired = $false
$unresolved = $false

function Submit-Worker($request) {
  if (-not $script:nativeWorker) {
    $start = New-Object Diagnostics.ProcessStartInfo
    $start.FileName = Join-Path $PSHOME 'powershell.exe'
    $start.Arguments = '-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "' + $PSCommandPath + '" -Worker'
    $start.UseShellExecute = $false
    $start.CreateNoWindow = $true
    $start.RedirectStandardInput = $true
    $start.RedirectStandardOutput = $true
    $start.StandardOutputEncoding = [Console]::OutputEncoding
    $start.EnvironmentVariables['TEMP'] = Split-Path -Parent $PSCommandPath
    $start.EnvironmentVariables['TMP'] = $start.EnvironmentVariables['TEMP']
    $script:nativeWorker = [Diagnostics.Process]::Start($start)
  }
  $script:nativeWorker.StandardInput.WriteLine(($request | ConvertTo-Json -Depth 8 -Compress))
  $script:nativeWorker.StandardInput.Flush()
  $script:workerReply = $script:nativeWorker.StandardOutput.ReadLineAsync()
}

function Stop-Worker {
  $script:workerReply = $null
  if ($script:nativeWorker) {
    try {
      if (-not $script:nativeWorker.HasExited) { $script:nativeWorker.Kill() }
      return $script:nativeWorker.WaitForExit(250)
    } catch { return $false }
    finally {
      $script:nativeWorker.Dispose()
      $script:nativeWorker = $null
    }
  }
  return $true
}

function Find-DedicatedWindow($operation) {
  foreach ($handle in [BrowserHost]::TopLevelWindows($operation.request.marker)) {
    if ($operation.existing.Contains($handle)) { continue }
    $identity = Get-WindowIdentity $handle
    if (-not $identity -or $identity.path -ne $operation.path) { continue }
    $rect = New-Object BrowserHost+Rect
    if (-not [BrowserHost]::GetWindowRect([IntPtr]$handle,[ref]$rect)) { continue }
    $identity.style = [BrowserHost]::GetStyle([IntPtr]$handle,-16).ToInt64()
    $identity.rect = @{ x=$rect.Left; y=$rect.Top; width=$rect.Right-$rect.Left; height=$rect.Bottom-$rect.Top }
    $identity.attempt = $operation.request.attempt
    $identity.browser = $operation.request.browser
    $identity.parent = $operation.request.parent
    $identity
  }
}

function Close-DedicatedWindow([long]$deadline = ($clock.ElapsedMilliseconds + 3000)) {
  if (Test-WindowIdentity $script:window) {
    $handle = [IntPtr]([long]$script:window.handle)
    [void][BrowserHost]::ShowWindowAsync($handle,0)
    [void][BrowserHost]::PostMessageW($handle,0x0010,[IntPtr]::Zero,[IntPtr]::Zero)
    while ((Test-WindowIdentity $script:window) -and $clock.ElapsedMilliseconds -lt $deadline) {
      Start-Sleep -Milliseconds 50
    }
  }
  $script:unresolved = [bool](Test-WindowIdentity $script:window)
  if ($script:unresolved) { return $false }
  $script:window = $null
  $script:shown = $null
  return $true
}

function Set-HostedVisibility {
  if (-not (Test-WindowIdentity $script:window) -or $script:unresolved) { return }
  $handle = [IntPtr]([long]$script:window.handle)
  $parent = [IntPtr]([long]$script:window.parent)
  $foregroundWindow = [BrowserHost]::GetForegroundWindow()
  $foreground = $foregroundWindow -eq $parent -or $foregroundWindow -eq $handle -or
    [BrowserHost]::GetAncestor($foregroundWindow,2) -eq $parent
  $visible = $script:desired -and $foreground
  if ($script:shown -ne $visible) {
    [void][BrowserHost]::ShowWindowAsync($handle,$(if ($visible) { 8 } else { 0 }))
    $script:shown = $visible
    Write-Reply @{ timing=$true; stage='visible'; elapsed=0; browser=$script:window.browser; reason=$(if ($visible) { 'shown' } else { 'hidden' }) }
  }
}

function Write-Outcome($request, [bool]$ok, $data, [string]$stage, [string]$reason, [bool]$uncertain, [long]$elapsed, [string]$browser) {
  Write-Reply @{ id=$request.id; ok=$ok; data=$data; stage=$stage; reason=$reason; uncertain=$uncertain; elapsed=$elapsed; browser=$browser }
}

function Write-Phase([string]$reason) {
  Write-Reply @{ timing=$true; stage=$script:current.stage; elapsed=$clock.ElapsedMilliseconds-$script:current.phaseStarted; browser=$script:current.browser; reason=$reason }
}

function Start-Phase([string]$stage) {
  Write-Phase 'ok'
  $script:current.stage = $stage
  $script:current.phaseStarted = $clock.ElapsedMilliseconds
}

function Complete-Work([bool]$ok, $data, [string]$reason, [bool]$uncertain) {
  $operation = $script:current
  if ($operation.command -eq 'open') { Write-Phase $(if ($ok) { 'ok' } else { $reason }) }
  $script:current = $null
  Write-Outcome $operation.request $ok $data $operation.stage $reason $uncertain ($clock.ElapsedMilliseconds - $operation.started) $operation.browser
}

function Abort-Work([string]$reason) {
  $stopped = Stop-Worker
  $cleaning = $clock.ElapsedMilliseconds
  $deadline = $cleaning + 3000
  if (-not $script:window -and $script:current.command -eq 'open' -and $script:current.path) {
    # ShellExecute may already have handed the request to the browser process.
    do {
      $candidates = @(Find-DedicatedWindow $script:current)
      if ($candidates.Count -eq 1) { $script:window = $candidates[0]; break }
      if ($candidates.Count -gt 1) { break }
      Start-Sleep -Milliseconds 75
    } while ($clock.ElapsedMilliseconds -lt $deadline)
  }
  $closed = Close-DedicatedWindow $deadline
  Write-Reply @{ timing=$true; stage='cleanup'; elapsed=$clock.ElapsedMilliseconds-$cleaning; browser=$script:current.browser; reason=$(if ($closed) { 'ok' } else { 'close-unconfirmed' }) }
  Complete-Work $false $null $reason (-not ($closed -and $stopped))
}

function Handle-Request($request) {
  switch ($request.command) {
    'list' {
      Write-Outcome $request $true @{ installed=@($browserSpecs.Keys | Where-Object { Resolve-Browser $_ }) } 'list' '' $false 0 ''
      return
    }
    'visible' {
      $script:desired = [bool]$request.visible
      if (-not $script:current -or $script:current.command -ne 'open') { Set-HostedVisibility }
      Write-Outcome $request $true @{} 'visible' '' $false 0 ''
      return
    }
    'cancel' {
      $browser = if ($script:window) { $script:window.browser } elseif ($script:current) { $script:current.browser } else { '' }
      if ($script:current -and $script:current.command -eq 'open' -and $script:current.request.attempt -eq $request.attempt) {
        Abort-Work 'cancelled'
        $closed = -not $script:unresolved
      } elseif ($script:window -and $script:window.attempt -eq $request.attempt) {
        $closed = Close-DedicatedWindow
      } else { $closed = $true }
      Write-Outcome $request $closed @{} 'cleanup' 'cancelled' (-not $closed) 0 $browser
      return
    }
    { $_ -in 'release','shutdown' } {
      $browser = if ($script:window) { $script:window.browser } elseif ($script:current) { $script:current.browser } else { '' }
      $started = $clock.ElapsedMilliseconds
      if ($script:current) { Abort-Work 'cancelled'; $closed = -not $script:unresolved }
      else { $closed = Close-DedicatedWindow }
      Write-Outcome $request $closed @{} 'cleanup' $(if ($closed) { '' } else { 'close-unconfirmed' }) (-not $closed) ($clock.ElapsedMilliseconds-$started) $browser
      return
    }
  }
  if ($script:current) {
    Write-Outcome $request $false $null $request.command 'busy' $false 0 $request.browser
    return
  }
  $started = $clock.ElapsedMilliseconds
  $browser = if ($request.command -eq 'open') { $request.browser } elseif ($script:window) { $script:window.browser } else { '' }
  $script:current = @{ request=$request; command=$request.command; stage=$request.command; started=$started; phaseStarted=$started; deadline=$started+2000; browser=$browser }
  try {
    if ($request.command -eq 'open') {
      $script:current.stage = 'launch'
      $script:current.deadline = $started + 15000
      if (Test-WindowIdentity $script:window) { Complete-Work $false $null 'window-still-owned' $false; return }
      $script:window = $null; $script:unresolved = $false; $script:shown = $null
      $path = Resolve-Browser $request.browser
      if (-not $path) { Complete-Work $false $null 'not-installed' $false; return }
      $existing = New-Object 'Collections.Generic.HashSet[long]'
      foreach ($handle in [BrowserHost]::TopLevelWindows('')) { [void]$existing.Add($handle) }
      $script:current.path = $path
      $script:current.existing = $existing
      $script:desired = [bool]$request.visible
      Submit-Worker @{ command='launch'; path=$path; landing=$request.landing }
    } else {
      if (-not (Test-WindowIdentity $script:window) -or $script:unresolved) { Complete-Work $false $null 'window-closed' $false; return }
      Set-HostedVisibility
      if ($request.command -eq 'bounds' -and -not $script:shown) {
        Complete-Work $true @{ deferred=$true } '' $false
        return
      }
      $request | Add-Member -NotePropertyName window -NotePropertyValue $script:window
      Submit-Worker $request
    }
  } catch { Abort-Work 'worker-unavailable' }
}

function Handle-Worker {
  $line = $script:workerReply.Result
  $script:workerReply = $null
  if ($null -eq $line) { Abort-Work 'worker-unavailable'; return }
  $reply = $line | ConvertFrom-Json
  if ($reply.progress) {
    Start-Phase $reply.progress
    $script:workerReply = $script:nativeWorker.StandardOutput.ReadLineAsync()
    return
  }
  if (-not $reply.ok) {
    if ($reply.stage) { $script:current.stage = $reply.stage }
    if ($script:current.command -eq 'capture' -and $reply.reason -eq 'capture-unavailable') {
      Complete-Work $false $null $reply.reason $false
    } else { Abort-Work $reply.reason }
    return
  }
  switch ($script:current.stage) {
    'launch' {
      Start-Phase 'identify'
      $script:current.probe = 0
    }
    { $_ -in 'attach','clip' } {
      Set-HostedVisibility
      Complete-Work $true @{ attached=$true; handle=$script:window.handle } '' $false
    }
    'detach' {
      $script:window = $null; $script:shown = $null
      Complete-Work $true @{} '' $false
    }
    default { Complete-Work $true $reply.data '' $false }
  }
}

$inputStream = [IO.StreamReader]::new([Console]::OpenStandardInput(),[Console]::InputEncoding)
try {
  $inputLine = $inputStream.ReadLineAsync()
  while ($true) {
    if ($inputLine.IsCompleted) {
      $line = $inputLine.Result
      if ($null -eq $line) { break }
      $inputLine = $inputStream.ReadLineAsync()
      $request = $line | ConvertFrom-Json
      Handle-Request $request
      if ($request.command -eq 'shutdown' -and -not $unresolved) { break }
    }
    if ($current -and $clock.ElapsedMilliseconds -ge $current.deadline) { Abort-Work 'timeout' }
    if ($workerReply -and $workerReply.IsCompleted) {
      try { Handle-Worker } catch { if ($current) { Abort-Work 'worker-unavailable' } }
    }
    if ($current -and $current.stage -eq 'identify' -and $clock.ElapsedMilliseconds -ge $current.probe) {
      $current.probe = $clock.ElapsedMilliseconds + 100
      try {
        $candidates = @(Find-DedicatedWindow $current)
        if ($candidates.Count -gt 1) { Complete-Work $false $null 'ambiguous-window' $false }
        elseif ($candidates.Count -eq 1 -and $current.match -eq $candidates[0].handle) {
          # A supervisor-owned record precedes all changes to the native window.
          $window = $candidates[0]
          $handle = [IntPtr]([long]$window.handle)
          if ([BrowserHost]::GetForegroundWindow() -eq $handle) {
            [void][BrowserHost]::SetForegroundWindow([IntPtr]([long]$window.parent))
          }
          Start-Phase 'attach'
          $current.deadline = $clock.ElapsedMilliseconds + 2000
          $payload = $current.request | Select-Object x,y,width,height,scale,parent
          $payload | Add-Member -NotePropertyName command -NotePropertyValue 'attach'
          $payload | Add-Member -NotePropertyName window -NotePropertyValue $window
          Submit-Worker $payload
        } else {
          $current.match = if ($candidates.Count -eq 1) { $candidates[0].handle } else { $null }
        }
      } catch { if ($current) { Abort-Work 'worker-unavailable' } }
    }
    $delay = if ($current) { 20 } else { -1 }
    $wait = if ($workerReply) { @($inputLine,$workerReply) } else { @($inputLine) }
    [void][Threading.Tasks.Task]::WaitAny([Threading.Tasks.Task[]]$wait,$delay)
  }
} finally {
  if ($current) { Abort-Work 'cancelled' }
  else {
    [void](Stop-Worker)
    [void](Close-DedicatedWindow)
  }
}
