param(
  [string]$Url = $env:PAGEMESH_URL
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
$OutputEncoding = [Console]::OutputEncoding

$script:BrowserNames = @(
  'msedge', 'chrome', 'quark', 'firefox', 'brave', 'opera', 'vivaldi',
  '360se', '360chrome', 'sogouexplorer', 'qqbrowser', 'liebao', 'maxthon'
)

if (-not $Url) {
  Write-Output 'FAIL:no-url'
  exit 1
}

Add-Type -TypeDefinition @"
using System;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;

public class PageMeshWin
{
    public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    [DllImport("user32.dll")]
    public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);

    [DllImport("user32.dll")]
    public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

    [DllImport("user32.dll")]
    public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

    [DllImport("user32.dll")]
    public static extern bool SetForegroundWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern bool BringWindowToTop(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);

    [DllImport("user32.dll")]
    public static extern IntPtr GetForegroundWindow();

    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern IntPtr OpenProcess(uint dwDesiredAccess, bool bInheritHandle, int dwProcessId);

    [DllImport("advapi32.dll", SetLastError = true)]
    public static extern bool OpenProcessToken(IntPtr ProcessHandle, uint DesiredAccess, out IntPtr TokenHandle);

    [DllImport("advapi32.dll", SetLastError = true)]
    public static extern bool GetTokenInformation(IntPtr TokenHandle, int TokenInformationClass, out int TokenInformation, int TokenInformationLength, out int ReturnLength);

    [DllImport("kernel32.dll")]
    public static extern bool CloseHandle(IntPtr hObject);

    [DllImport("advapi32.dll", EntryPoint = "GetTokenInformation", SetLastError = true)]
    static extern bool GetTokenBuffer(IntPtr token, int kind, IntPtr buffer, int length, out int needed);

    [DllImport("advapi32.dll")]
    static extern IntPtr GetSidSubAuthorityCount(IntPtr sid);

    [DllImport("advapi32.dll")]
    static extern IntPtr GetSidSubAuthority(IntPtr sid, uint index);

    public static int CurrentIntegrity()
    {
        IntPtr token;
        if (!OpenProcessToken(System.Diagnostics.Process.GetCurrentProcess().Handle, 8, out token)) return -1;
        IntPtr buffer = IntPtr.Zero;
        try
        {
            int needed;
            GetTokenBuffer(token, 25, IntPtr.Zero, 0, out needed);
            buffer = Marshal.AllocHGlobal(needed);
            if (!GetTokenBuffer(token, 25, buffer, needed, out needed)) return -1;
            IntPtr sid = Marshal.ReadIntPtr(buffer);
            byte count = Marshal.ReadByte(GetSidSubAuthorityCount(sid));
            return Marshal.ReadInt32(GetSidSubAuthority(sid, (uint)(count - 1)));
        }
        finally { if (buffer != IntPtr.Zero) Marshal.FreeHGlobal(buffer); CloseHandle(token); }
    }

    const uint PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
    const uint TOKEN_QUERY = 0x0008;
    const int TokenElevation = 20;
    const uint SWP_NOSIZE = 0x0001;
    const uint SWP_NOMOVE = 0x0002;
    const uint SWP_SHOWWINDOW = 0x0040;
    static readonly IntPtr HWND_TOPMOST = new IntPtr(-1);
    static readonly IntPtr HWND_NOTOPMOST = new IntPtr(-2);

    public static int IsElevated(int pid)
    {
        IntPtr handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
        if (handle == IntPtr.Zero) return -1;

        IntPtr token;
        if (!OpenProcessToken(handle, TOKEN_QUERY, out token))
        {
            CloseHandle(handle);
            return -1;
        }

        int elevated;
        int size;
        bool ok = GetTokenInformation(token, TokenElevation, out elevated, 4, out size);
        CloseHandle(token);
        CloseHandle(handle);
        if (!ok) return -1;
        return elevated != 0 ? 1 : 0;
    }

    public static bool IsBrowserClass(string name)
    {
        if (String.IsNullOrEmpty(name)) return false;
        return name.StartsWith("Chrome_WidgetWin", StringComparison.Ordinal)
            || name == "MozillaWindowClass"
            || name.Contains("ApplicationFrameWindow");
    }

    public static IntPtr[] GetBrowserHandles(int[] pids)
    {
        var list = new List<IntPtr>();
        if (pids == null || pids.Length == 0) return list.ToArray();

        EnumWindows(delegate(IntPtr h, IntPtr l)
        {
            uint pid;
            GetWindowThreadProcessId(h, out pid);
            if (Array.IndexOf(pids, (int)pid) < 0) return true;

            var cls = new StringBuilder(256);
            GetClassName(h, cls, 256);
            if (IsBrowserClass(cls.ToString())) list.Add(h);
            return true;
        }, IntPtr.Zero);

        return list.ToArray();
    }

    public static string Title(IntPtr h)
    {
        if (h == IntPtr.Zero) return String.Empty;
        var text = new StringBuilder(512);
        GetWindowText(h, text, 512);
        return text.ToString();
    }

    public static bool Activate(IntPtr h)
    {
        if (h == IntPtr.Zero) return false;

        ShowWindow(h, 9); // SW_RESTORE
        SetWindowPos(h, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW);
        BringWindowToTop(h);
        bool foreground = SetForegroundWindow(h);
        System.Threading.Thread.Sleep(150);
        SetWindowPos(h, HWND_NOTOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW);
        return foreground || GetForegroundWindow() == h;
    }
}
"@

$integrity = [PageMeshWin]::CurrentIntegrity()
if ($integrity -ge 0 -and $integrity -lt 8192) {
  [pscustomobject]@{ status = 'failed'; reason = 'low-integrity' } | ConvertTo-Json -Compress
  exit 1
}

# Add-Type needs a writable compile directory. Browsers must inherit their normal
# environment instead of the application's private helper temp directory.
if ($env:PAGEMESH_BROWSER_TEMP) { $env:TEMP = $env:PAGEMESH_BROWSER_TEMP }
if ($env:PAGEMESH_BROWSER_TMP) { $env:TMP = $env:PAGEMESH_BROWSER_TMP }

# Resolve the association for the actual URL scheme, not always HTTP.
function Get-DefaultBrowserInfo {
  $scheme = ([Uri]$Url).Scheme
  try {
    $progId = (Get-ItemProperty "HKCU:\Software\Microsoft\Windows\Shell\Associations\UrlAssociations\$scheme\UserChoice" -ErrorAction Stop).ProgId
    $command = (Get-ItemProperty "Registry::HKEY_CLASSES_ROOT\$progId\shell\open\command" -ErrorAction Stop).'(default)'
    if ($command -match '^\s*"([^"]+)"') { $exe = $matches[1] }
    elseif ($command -match '^\s*([^\s]+)') { $exe = $matches[1] }
    else { return $null }
    $procName = [IO.Path]::GetFileNameWithoutExtension($exe)
    if ($script:BrowserNames -notcontains $procName) { return $null }
    if (-not (Test-Path -LiteralPath $exe)) { return $null }
    return [pscustomobject]@{ Proc = $procName; Path = $exe; Default = $true }
  } catch { return $null }
}

function Test-ElevatedBrowser([string]$procName) {
  foreach ($item in @(Get-Process -Name $procName -ErrorAction SilentlyContinue)) {
    # Unknown integrity is not evidence that a process is safe to reuse.
    if ([PageMeshWin]::IsElevated([int]$item.Id) -ne 0) { return $true }
  }
  return $false
}

function Get-Candidates {
  $programsX86 = [Environment]::GetEnvironmentVariable('ProgramFiles(x86)')
  $default = Get-DefaultBrowserInfo
  $seen = @{}
  if ($default) { $seen[$default.Proc] = $true; $default }
  $known = @(
    @('quark', "$env:LOCALAPPDATA\Programs\Quark\quark.exe"),
    @('msedge', "$programsX86\Microsoft\Edge\Application\msedge.exe"),
    @('msedge', "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe"),
    @('chrome', "$env:ProgramFiles\Google\Chrome\Application\chrome.exe"),
    @('chrome', "$programsX86\Google\Chrome\Application\chrome.exe"),
    @('chrome', "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe"),
    @('firefox', "$env:ProgramFiles\Mozilla Firefox\firefox.exe")
  )
  foreach ($name in $script:BrowserNames) {
    if ($seen.ContainsKey($name)) { continue }
    $running = @(Get-Process -Name $name -ErrorAction SilentlyContinue)
    foreach ($item in $running) {
      if ($item.Path -and (Test-Path -LiteralPath $item.Path)) {
        $seen[$name] = $true
        [pscustomobject]@{ Proc = $name; Path = $item.Path; Default = $false }
        break
      }
    }
  }
  foreach ($entry in $known) {
    if (-not $seen.ContainsKey($entry[0]) -and (Test-Path -LiteralPath $entry[1])) {
      $seen[$entry[0]] = $true
      [pscustomobject]@{ Proc = $entry[0]; Path = $entry[1]; Default = $false }
    }
  }
}

function Get-TargetHandles([string]$procName) {
  $ids = @()
  foreach ($item in @(Get-Process -Name $procName -ErrorAction SilentlyContinue)) {
    if ([PageMeshWin]::IsElevated([int]$item.Id) -eq 0) { $ids += [int]$item.Id }
  }
  if ($ids.Count -eq 0) { return @() }
  return @([PageMeshWin]::GetBrowserHandles([int[]]$ids))
}

$attempts = @()
$candidates = @(Get-Candidates)
# Bound work even on machines with many installed browsers.
foreach ($browser in @($candidates | Select-Object -First 3)) {
  if (Test-ElevatedBrowser $browser.Proc) {
    $attempts += "$($browser.Proc):elevated"
    continue
  }
  $before = @{}
  foreach ($handle in @(Get-TargetHandles $browser.Proc)) {
    $before[$handle.ToInt64()] = [PageMeshWin]::Title($handle)
  }
  try {
    # Launch the resolved browser itself. Shell URL dispatch can silently lose a URL.
    # Quote the URL as one argument; no URL data is evaluated as PowerShell code.
    $quoted = '"' + $Url.Replace('"', '%22') + '"'
    $arguments = @('--new-window', $quoted)
    if ($browser.Proc -eq 'firefox') { $arguments = @('-new-window', $quoted) }
    # Let Windows launch the resolved browser in the desktop session.
    $desktopShell = New-Object -ComObject Shell.Application
    $desktopShell.ShellExecute($browser.Path, ($arguments -join ' '), '', 'open', 1)
  } catch {
    $attempts += "$($browser.Proc):start-failed:$($_.Exception.Message)"
    continue
  }
  $deadline = (Get-Date).AddSeconds(7)
  $target = [IntPtr]::Zero
  while ((Get-Date) -lt $deadline) {
    foreach ($handle in @(Get-TargetHandles $browser.Proc)) {
      $key = $handle.ToInt64()
      $title = [PageMeshWin]::Title($handle)
      # An unrelated existing window is never confirmation for this request.
      if ($title.Trim() -and (-not $before.ContainsKey($key) -or $before[$key] -ne $title)) {
        $target = $handle
        break
      }
    }
    if ($target -ne [IntPtr]::Zero) { break }
    Start-Sleep -Milliseconds 150
  }
  if ($target -eq [IntPtr]::Zero) {
    $attempts += "$($browser.Proc):no-navigation-window:before=$($before.Count):after=$(@(Get-TargetHandles $browser.Proc).Count):processes=$(@(Get-Process -Name $browser.Proc -ErrorAction SilentlyContinue).Count)"
    continue
  }
  $foreground = [PageMeshWin]::Activate($target)
  # Navigation and focus are separate outcomes. Windows may refuse focus stealing.
  [pscustomobject]@{
    status = 'opened'
    browser = $browser.Proc
    fallback = -not $browser.Default
    foreground = $foreground
    attempts = $attempts
  } | ConvertTo-Json -Compress
  exit 0
}
[pscustomobject]@{ status = 'failed'; reason = 'no-navigation-window'; attempts = $attempts } | ConvertTo-Json -Compress
exit 1
