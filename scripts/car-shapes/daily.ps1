# The daily run of `pnpm car-shapes`, for Windows Task Scheduler: starts Docker and the local
# database if they're down, makes as many shapes as today's free GPU time allows, and logs to
# .cache/car-shapes/daily.log.
#
#   Register (once):  powershell -ExecutionPolicy Bypass -File scripts/car-shapes/daily.ps1 -Register
#   Run now:          Start-ScheduledTask -TaskName "Phronesis car shapes"
#   Remove:           Unregister-ScheduledTask -TaskName "Phronesis car shapes"
param([switch]$Register, [string]$At = "09:00")

$root = Resolve-Path (Join-Path $PSScriptRoot "../..")
$task = "Phronesis car shapes"

if ($Register) {
  $action = New-ScheduledTaskAction -Execute "powershell.exe" `
    -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`"" -WorkingDirectory $root
  $trigger = New-ScheduledTaskTrigger -Daily -At $At
  # Runs when the laptop next wakes if it was off at that time; gives up after 3 hours.
  $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -RunOnlyIfNetworkAvailable `
    -ExecutionTimeLimit (New-TimeSpan -Hours 3) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
  Register-ScheduledTask -TaskName $task -Action $action -Trigger $trigger -Settings $settings `
    -Description "Makes hologram shapes for more car generations each day (pnpm car-shapes)." -Force | Out-Null
  Write-Output "Registered '$task' daily at $At."
  exit 0
}

$log = Join-Path $root ".cache/car-shapes/daily.log"
New-Item -ItemType Directory -Force (Split-Path $log) | Out-Null
function Say($text) { "$(Get-Date -Format 'yyyy-MM-dd HH:mm') $text" | Tee-Object -FilePath $log -Append }

Set-Location $root
# Node writes UTF-8 (the "·" in car names); read it as such.
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$env:Path = "$env:LOCALAPPDATA\Programs\DockerDesktop\resources\bin;$env:APPDATA\npm;$env:Path"

docker info *> $null
if ($LASTEXITCODE -ne 0) {
  Say "Starting Docker Desktop"
  Start-Process "$env:LOCALAPPDATA\Programs\DockerDesktop\Docker Desktop.exe"
  foreach ($i in 1..60) {
    Start-Sleep -Seconds 5
    docker info *> $null
    if ($LASTEXITCODE -eq 0) { break }
  }
  if ($LASTEXITCODE -ne 0) { Say "Docker didn't start; nothing made today."; exit 1 }
}
docker compose up -d --wait postgres *> $null

Say "Making car shapes"
pnpm car-shapes 2>&1 | ForEach-Object { Say $_ }
