# CI's check of the server's Setup as people use it: every page, clicked through with the choices it suggests.
param([Parameter(Mandatory = $true)][string]$Setup)

$ErrorActionPreference = 'Stop'
$program = Join-Path $env:ProgramFiles 'VRCX-Headless-Server'
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class Win {
    delegate bool Callback(IntPtr window, IntPtr extra);
    [DllImport("user32.dll")] static extern bool EnumWindows(Callback callback, IntPtr extra);
    [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr parent, Callback callback, IntPtr extra);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr window);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr window, StringBuilder text, int size);
    [DllImport("user32.dll")] static extern IntPtr GetDlgItem(IntPtr dialog, int id);
    [DllImport("user32.dll")] static extern bool PostMessage(IntPtr window, uint message, IntPtr w, IntPtr l);
    static string Text(IntPtr window) { var text = new StringBuilder(2048); GetWindowText(window, text, 2048); return text.ToString(); }
    public static IntPtr Dialog(uint process) {
        IntPtr found = IntPtr.Zero;
        EnumWindows((window, extra) => {
            uint owner; GetWindowThreadProcessId(window, out owner);
            if (owner == process && IsWindowVisible(window) && GetDlgItem(window, 1) != IntPtr.Zero) found = window;
            return found == IntPtr.Zero;
        }, IntPtr.Zero);
        return found;
    }
    public static string[] Page(IntPtr dialog) {
        var texts = new List<string>();
        EnumChildWindows(dialog, (window, extra) => {
            if (IsWindowVisible(window) && Text(window).Trim() != "") texts.Add(Text(window).Replace("\r\n", " "));
            return true;
        }, IntPtr.Zero);
        return texts.ToArray();
    }
    public static bool ClickNext(IntPtr dialog) {
        var button = GetDlgItem(dialog, 1);
        return IsWindowVisible(button) && IsWindowEnabled(button) && PostMessage(button, 0x00F5, IntPtr.Zero, IntPtr.Zero);
    }
}
'@

$process = Start-Process -FilePath $Setup -PassThru
$end = (Get-Date).AddMinutes(5)
$seen = @()
$shown = ''
while (-not $process.HasExited) {
    if ((Get-Date) -gt $end) { throw "Setup did not end. Its last page: $shown" }
    Start-Sleep -Milliseconds 700
    $dialog = [Win]::Dialog($process.Id)
    if ($dialog -eq [IntPtr]::Zero) { continue }
    $page = [Win]::Page($dialog) -join ' | '
    if ($page -match 'could not|did not answer') { throw "Setup failed: $page" }
    # Not each file it unpacks.
    if ($page -ne $shown) { $shown = $page; if ($page -notmatch 'Please wait') { $seen += $page } }
    $null = [Win]::ClickNext($dialog)
}
$seen | ForEach-Object { Write-Host "PAGE  $_" }
if ($process.ExitCode -ne 0) { throw "Setup exited with $($process.ExitCode)." }
foreach ($text in 'starts with Windows', 'other devices on my network', 'The server is running') {
    if (-not ($seen -match $text)) { throw "No page said: $text" }
}

# From another device, as the page suggested.
$address = (Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' })[0].IPAddress
if ((Invoke-WebRequest "http://${address}:9000/" -UseBasicParsing -TimeoutSec 10).StatusCode -ne 200) { throw "It does not answer on $address." }
if (-not (Get-NetFirewallRule -DisplayName 'VRCX-Headless Server' -ErrorAction SilentlyContinue)) { throw 'No firewall rule.' }

# The last page's "Sign in to VRChat" opens a window that asks for the name.
$window = $null
for ($i = 0; $i -lt 40 -and -not $window; $i++) {
    Start-Sleep -Milliseconds 500
    $window = Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -match 'command\.ts"? +login' }
}
if (-not $window) { throw 'The sign-in window did not open.' }
Start-Sleep 5
if (-not (Get-Process -Id $window.ProcessId -ErrorAction SilentlyContinue)) { throw 'The sign-in window ended by itself.' }
Stop-Process -Id $window.ParentProcessId, $window.ProcessId -Force -ErrorAction SilentlyContinue

$menu = Join-Path $env:ProgramData 'Microsoft\Windows\Start Menu\Programs\VRCX-Headless Server'
$names = (Get-ChildItem $menu).BaseName | Sort-Object
if (($names -join ', ') -ne 'Commands, Open the server, Settings, Sign in to VRChat') { throw "The Start menu has: $names" }

Start-Process -FilePath "$program\uninstall.exe" -ArgumentList '/S', "_?=$program" -Wait
Remove-Item -Recurse -Force (Join-Path $env:ProgramData 'VRCX-Headless-Server')
Write-Host 'Clicking through Setup works.'
