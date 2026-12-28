# CI's check of the server's Setup: installs, updates and removes the server silently, as the desktop app does.
param(
    [Parameter(Mandatory = $true)][string]$Setup,
    [Parameter(Mandatory = $true)][string]$Version
)

$ErrorActionPreference = 'Stop'
$service = 'VRCXHeadlessServer'
if (Get-Service $service -ErrorAction SilentlyContinue) { throw 'The server is installed here already.' }
$port = 9123
$program = Join-Path $env:ProgramFiles 'VRCX-Headless-Server'
$place = Join-Path $env:ProgramData 'VRCX-Headless-Server'
$log = Join-Path $place 'logs\vrcx-headless-service.out.log'

function Fail([string]$Text) {
    if (Test-Path "$place\logs") {
        Get-ChildItem "$place\logs" | ForEach-Object { Write-Host "--- $($_.Name)"; Get-Content $_.FullName -Tail 60 }
    }
    throw $Text
}

function Install([string[]]$Options) {
    $process = Start-Process -FilePath $Setup -ArgumentList (@('/S') + $Options) -PassThru
    if (-not $process.WaitForExit(300000)) { Fail 'Setup did not end.' }
    if ($process.ExitCode -ne 0) { Fail "Setup exited with $($process.ExitCode)." }
}

function Test-Answer {
    try { (Invoke-WebRequest "http://127.0.0.1:$port/" -UseBasicParsing -TimeoutSec 5).StatusCode -eq 200 } catch { $false }
}

function Test-Access {
    $others = Get-Item $place, "$place\data", "$place\logs", "$place\server.env", "$place\data\VRCX.sqlite3" |
        ForEach-Object { (Get-Acl $_.FullName).Access.IdentityReference.Value } |
        Where-Object { $_ -notin 'NT AUTHORITY\SYSTEM', 'BUILTIN\Administrators', "NT SERVICE\$service" }
    if ($others) { Fail "Others can reach the database: $others" }
}

# What another user could have left: a folder of theirs, open to everyone, with settings that Setup must not load.
New-Item -ItemType Directory "$place\data" | Out-Null
Set-Content "$place\server.env" 'VRCX_SERVER_PORT=9999'
icacls $place /grant '*S-1-1-0:(OI)(CI)F' /T /Q | Out-Null
icacls $place /setowner '*S-1-5-32-545' /T /Q | Out-Null

Install @('/LOCAL', "/PORT=$port")
$moved = @(Get-Item "$place-moved-*")
if ($moved.Count -ne 1) { Fail 'The folder of another user was not moved away.' }
Remove-Item -Recurse -Force $moved
if (-not (Test-Answer)) { Fail 'The server does not answer.' }
if ((Get-Content "$program\url" -Raw).Trim() -ne "http://127.0.0.1:$port") { Fail 'Setup left the wrong address.' }
$listening = Get-NetTCPConnection -State Listen -LocalPort $port
if ($listening.LocalAddress -ne '127.0.0.1') { Fail "/LOCAL listens on $($listening.LocalAddress)." }

$details = Get-CimInstance Win32_Service -Filter "Name='$service'"
if ($details.StartName -ne "NT SERVICE\$service") { Fail "The service runs as $($details.StartName)." }
if ($details.StartMode -ne 'Auto') { Fail "The service's start mode is $($details.StartMode)." }
Test-Access

# Only administrators may change what administrators run or load.
if ((Get-Acl "$place\server.env").Access | Where-Object { $_.IdentityReference -like '*\VRCXHeadlessServer' -and "$($_.FileSystemRights)" -match 'Write|Modify|FullControl' }) {
    Fail 'The service can change its settings file.'
}
$privileges = & sc.exe qprivs $service | Out-String
if ($privileges -match 'SeImpersonatePrivilege' -or $privileges -notmatch 'SeChangeNotifyPrivilege') { Fail "The service's rights: $privileges" }
$owner = (Get-Acl "$place\data\VRCX.sqlite3").Owner
if ($owner -ne "NT SERVICE\$service") { Fail "The database belongs to $owner." }

& "$program\vrcx-headless.cmd" info
if ($LASTEXITCODE -ne 0) { Fail "info exited with $LASTEXITCODE." }

# The line that asks for administrator rights, run without asking: its quotes must survive, and it opens in the program's folder.
$elevate = @(Get-Content "$program\vrcx-headless.cmd" | Where-Object { $_ -match 'Start-Process -Verb RunAs' })
if ($elevate.Count -ne 1) { Fail 'The line that asks for administrator rights is not there.' }
$folder = Join-Path $env:TEMP 'elevate test'
New-Item -ItemType Directory -Force $folder | Out-Null
Set-Content "$folder\show.cmd" '@echo In %CD% with %*'
Set-Content "$folder\run.cmd" @(
    '@echo off'
    "set `"ROOT=$program\`""
    "set `"SELF=$folder\show.cmd`""
    'set "ARGS=import "C:\a b.sqlite3""'
    $elevate[0].Replace('Start-Process -Verb RunAs', 'Start-Process -NoNewWindow -Wait').Replace('/k', '/c')
)
$shown = (& "$folder\run.cmd" | Out-String).Trim()
if ($shown -ne "In $program with import `"C:\a b.sqlite3`"") { Fail "Elevating would run: $shown" }

# Needs the database for itself, so the service stops its server for it and starts it again.
& "$program\vrcx-headless.cmd" reset-activity-cache
if ($LASTEXITCODE -ne 0) { Fail "reset-activity-cache exited with $LASTEXITCODE." }
for ($i = 0; $i -lt 60 -and -not (Test-Answer); $i++) { Start-Sleep 1 }
if (-not (Test-Answer)) { Fail 'The server does not answer after a maintenance command.' }

& "$program\vrcx-headless.cmd" stop
if (-not (Select-String -Path $log -SimpleMatch 'Shutting down (' -Quiet)) { Fail 'The server was killed, not stopped.' }
& "$program\vrcx-headless.cmd" migrate
if ($LASTEXITCODE -ne 0) { Fail "migrate exited with $LASTEXITCODE." }
if ((Get-Service $service).Status -ne 'Stopped') { Fail 'A command left a stopped server running.' }
& "$program\vrcx-headless.cmd" start

# A file in a folder the service can't open.
$mine = Join-Path $folder 'mine.sqlite3'
Copy-Item "$place\data\VRCX.sqlite3" $mine
& "$program\vrcx-headless.cmd" import $mine
if ($LASTEXITCODE -ne 0) { Fail "import exited with $LASTEXITCODE." }
if (Get-ChildItem "$place\import") { Fail 'The copy to import was left.' }
for ($i = 0; $i -lt 60 -and -not (Test-Answer); $i++) { Start-Sleep 1 }
if (-not (Get-ChildItem "$place\data\backups" -Filter '*before-import*')) { Fail 'The import was not applied.' }

icacls $place /grant '*S-1-1-0:(OI)(CI)F' /Q | Out-Null
icacls "$place\data" /grant '*S-1-1-0:(OI)(CI)F' /Q | Out-Null
# Over the running server, with settings that must not replace the ones there are.
Install @('/NETWORK', '/PORT=9200')
if (-not (Test-Answer)) { Fail 'The server does not answer after an update.' }
Test-Access
if (Test-Path "$place-moved-*") { Fail 'An update moved its own data away.' }
if (-not (Get-ChildItem "$place\data\backups" -Filter '*before-import*')) { Fail 'An update lost the data.' }
if ((Get-Service $service).Status -ne 'Running') { Fail 'The service does not run after an update.' }

$entry = Get-ItemProperty 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\VRCX-Headless-Server'
if ($entry.DisplayVersion -ne $Version) { Fail "Windows lists version $($entry.DisplayVersion)." }

# `_?=` keeps the uninstaller in this process, so its end can be waited for.
Start-Process -FilePath "$program\uninstall.exe" -ArgumentList '/S', "_?=$program" -Wait
if (Get-Service $service -ErrorAction SilentlyContinue) { Fail 'The service is still there.' }
if (Test-Path "$program\app") { Fail 'The program is still there.' }
if (-not (Test-Path "$place\data\VRCX.sqlite3")) { Fail 'Removing the server deleted the data.' }
Remove-Item -Recurse -Force $place
Write-Host 'The Windows Setup works.'
