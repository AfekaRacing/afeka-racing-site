# Weekly backup of the car log to a folder on this computer. Hebrew guide: docs/car-log-setup.md
# ASCII only on purpose: Windows PowerShell 5.1 misreads Hebrew in files without a BOM.
# The secret key is read from the link file and is never written or printed.
#   Run once:        car-log-backup.ps1 -Folder "D:\backup"
#   Every week too:  car-log-backup.ps1 -Folder "D:\backup" -Install
param(
  [Parameter(Mandatory = $true)][string]$Folder,
  [string]$LinkFile = (Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'car-log-secret-link.txt'),
  # Private folder for the copy that runs every week. Never the backup folder: that one may be shared,
  # and anyone who can edit the script there could run code on this computer
  [string]$ScriptFolder = (Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'car-log-backup'),
  [switch]$Install
)
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$utf8 = New-Object Text.UTF8Encoding $false

function Write-Log([string]$text) {
  [IO.File]::AppendAllText((Join-Path $Folder 'backup-log.txt'), ('{0:yyyy-MM-dd HH:mm}  {1}{2}' -f (Get-Date), $text, "`r`n"), $utf8)
  Write-Output $text
}

$Folder = [IO.Path]::GetFullPath($Folder)
# A shared folder that disappeared (shortcut removed, OneDrive signed out) must fail, not be recreated only on this computer
if (-not (Test-Path -LiteralPath (Split-Path $Folder))) { throw "The parent folder does not exist: $Folder" }
[void](New-Item -ItemType Directory -Force -Path $Folder)
$work = $null
try {
  if ([IO.File]::ReadAllText($LinkFile) -notmatch '(https://[^/\s]+|http://localhost:\d+)/car-log#k=([\w-]+)') { throw 'The link file does not hold a full car log link' }
  $api = $Matches[1] + '/api/car-log'
  $key = $Matches[2]

  function New-Client {
    $c = New-Object Net.WebClient
    $c.Encoding = $utf8
    $c.Headers.Add('x-car-log-key', $key)
    $c
  }
  # The server can be slow to wake up, so every request gets three tries
  function Get-Text([string]$query) {
    for ($i = 1; ; $i++) {
      try { return (New-Client).DownloadString($api + $query) }
      catch { if ($i -ge 3) { throw }; Start-Sleep -Seconds (5 * $i) }
    }
  }

  $name = '{0:yyyy-MM-dd HHmm}' -f (Get-Date)
  $work = Join-Path $Folder ($name + ' (incomplete)')
  $done = Join-Path $Folder $name
  if (Test-Path $done) { throw "A backup from this minute already exists: $name" }
  [void](New-Item -ItemType Directory -Force -Path $work)

  # 1. Every version of every entry, exactly as the server sent it
  $pages = New-Object Collections.Generic.List[string]
  $after = 0; $rows = 0; $last = 0; $photos = @()
  while ($null -ne $after) {
    $text = Get-Text "?all=$after"
    $page = ConvertFrom-Json $text
    $pages.Add($text)
    $rows += @($page.rows).Count
    if (@($page.rows).Count) { $last = @($page.rows)[-1].seq }
    if ($page.photos) { $photos = @($page.photos) }
    $after = $page.next
  }
  [IO.File]::WriteAllText((Join-Path $work 'car-log.json'), ('{"pages":[' + ($pages -join ',') + ']}'), $utf8)

  # 2. Photos never change, so only new ones are downloaded
  $dir = Join-Path $Folder 'photos'
  [void](New-Item -ItemType Directory -Force -Path $dir)
  foreach ($p in $photos) {
    if ($p.id -notmatch '^[0-9a-fA-F-]{36}$') { throw 'Unexpected photo id' }
    $file = Join-Path $dir ($p.id + '.jpg')
    if (Test-Path $file) { continue }
    $jpeg = (ConvertFrom-Json (Get-Text "?photo=$($p.id)")).jpeg
    [IO.File]::WriteAllBytes($file + '.part', [Convert]::FromBase64String($jpeg))
    Move-Item -LiteralPath ($file + '.part') -Destination $file -Force
  }

  # 3. Excel. If only this fails, the full data above is still kept
  $excel = 'with Excel'
  try {
    if ((Get-Text '?xlsx=1') -notmatch '"xlsx":"([A-Za-z0-9+/=]+)"') { throw 'No Excel in the answer' }
    [IO.File]::WriteAllBytes((Join-Path $work 'car-log.xlsx'), [Convert]::FromBase64String($Matches[1]))
  } catch { $excel = 'WITHOUT Excel: ' + $_.Exception.Message }

  # 4. The guide. A guest link may not read it, so the log says when it is missing
  $guide = 'WITHOUT the guide (this link may not read it)'
  $mayGuide = $true
  try { [void](New-Client).DownloadString($api + '?gphotos=1') }
  catch {
    $code = if ($_.Exception.InnerException -is [Net.WebException]) { [int]$_.Exception.InnerException.Response.StatusCode } else { 0 }
    # 400: a site version from before the guide
    if ($code -in 400, 403) { $mayGuide = $false } else { throw }
  }
  if ($mayGuide -and (Get-Text '?gphotos=1') -match '^\{"photos":') {
    $pages = New-Object Collections.Generic.List[string]
    $after = 0; $guideRows = 0
    while ($null -ne $after) {
      $text = Get-Text "?guide=$after"
      $page = ConvertFrom-Json $text
      $pages.Add($text)
      $guideRows += @($page.rows).Count
      $after = $page.next
    }
    [IO.File]::WriteAllText((Join-Path $work 'guide.json'), ('{"pages":[' + ($pages -join ',') + ']}'), $utf8)
    $dir = Join-Path $Folder 'guide-photos'
    [void](New-Item -ItemType Directory -Force -Path $dir)
    foreach ($p in @((ConvertFrom-Json (Get-Text '?gphotos=1')).photos)) {
      if ($p.id -notmatch '^[0-9a-fA-F-]{36}$') { throw 'Unexpected photo id' }
      $file = Join-Path $dir ($p.id + '.jpg')
      if (Test-Path $file) { continue }
      $jpeg = (ConvertFrom-Json (Get-Text "?gphoto=$($p.id)")).jpeg
      [IO.File]::WriteAllBytes($file + '.part', [Convert]::FromBase64String($jpeg))
      Move-Item -LiteralPath ($file + '.part') -Destination $file -Force
    }
    $guide = "guide: $guideRows rows"
  }

  Move-Item -LiteralPath $work -Destination $done
  $work = $null

  # 5. Tell the site, so everyone sees when the last backup ran
  if ($excel -eq 'with Excel') {
    $c = New-Client
    $c.Headers.Add('Content-Type', 'application/json')
    [void]$c.UploadString($api, '{"backup":{"last":' + $last + ',"photos":' + $photos.Count + '}}')
  }
  Write-Log "OK: $rows saves, $($photos.Count) photos, $excel, $guide"

  if ($Install) {
    [void](New-Item -ItemType Directory -Force -Path $ScriptFolder)
    $copy = Join-Path ([IO.Path]::GetFullPath($ScriptFolder)) 'car-log-backup.ps1'
    if ($PSCommandPath -ne $copy) { Copy-Item -LiteralPath $PSCommandPath -Destination $copy -Force }
    $arguments = '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "{0}" -Folder "{1}" -LinkFile "{2}"' -f $copy, $Folder, [IO.Path]::GetFullPath($LinkFile)
    # A run that was missed because the computer was off starts when it is on again
    [void](Register-ScheduledTask -Force -TaskName 'Afeka car log weekly backup' `
      -Action (New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $arguments) `
      -Trigger (New-ScheduledTaskTrigger -Weekly -DaysOfWeek Sunday -At '12:00') `
      -Settings (New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RunOnlyIfNetworkAvailable -ExecutionTimeLimit (New-TimeSpan -Hours 1) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 30)))
    Write-Log 'Weekly backup is on: every Sunday at 12:00'
  }
  if ($excel -ne 'with Excel') { exit 1 }
} catch {
  Write-Log ('FAILED: ' + $_.Exception.Message)
  exit 1
}
