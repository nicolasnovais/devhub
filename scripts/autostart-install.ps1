$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$node = (Get-Command node).Source

if (-not (Test-Path (Join-Path $root 'web\dist\index.html'))) {
  Write-Host 'Gerando build da interface...'
  Push-Location $root
  try {
    npm run build
    if ($LASTEXITCODE -ne 0) { throw 'build falhou' }
  } finally {
    Pop-Location
  }
}

$data = Join-Path $root 'data'
New-Item -ItemType Directory -Force $data | Out-Null
$vbs = Join-Path $data 'launch.vbs'
$supervisor = Join-Path $root 'scripts\supervisor.ts'
@"
Set sh = CreateObject("WScript.Shell")
sh.CurrentDirectory = "$root"
sh.Run """$node"" ""$supervisor""", 0, False
"@ | Set-Content -Encoding ASCII $vbs

$startupLnk = Join-Path ([Environment]::GetFolderPath('Startup')) 'DEVHUB.lnk'

try {
  $action = New-ScheduledTaskAction -Execute 'wscript.exe' -Argument "`"$vbs`""
  $trigger = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero)
  Register-ScheduledTask -TaskName 'DEVHUB' -Action $action -Trigger $trigger -Settings $settings -Description 'Inicia o DEVHUB OS no logon' -Force | Out-Null
  if (Test-Path $startupLnk) { Remove-Item $startupLnk -Confirm:$false }
  Write-Host 'Autostart instalado como tarefa agendada "DEVHUB".'
} catch {
  Write-Host "Tarefa agendada recusada ($($_.Exception.Message)). Usando a pasta Inicializar."
  $shell = New-Object -ComObject WScript.Shell
  $lnk = $shell.CreateShortcut($startupLnk)
  $lnk.TargetPath = 'wscript.exe'
  $lnk.Arguments = "`"$vbs`""
  $lnk.WorkingDirectory = $root
  $lnk.Save()
  try { Unregister-ScheduledTask -TaskName 'DEVHUB' -Confirm:$false -ErrorAction Stop } catch {}
  Write-Host 'Autostart instalado como atalho na pasta Inicializar.'
}
Write-Host "Para abrir agora: wscript `"$vbs`""
