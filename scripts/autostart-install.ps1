$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$node = (Get-Command node).Source

if (-not (Test-Path (Join-Path $root 'web\dist\index.html'))) {
  Write-Host 'Gerando build da interface...'
  Push-Location $root
  npm run build
  Pop-Location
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

try {
  $action = New-ScheduledTaskAction -Execute 'wscript.exe' -Argument "`"$vbs`""
  $trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero)
  Register-ScheduledTask -TaskName 'DEVHUB' -Action $action -Trigger $trigger -Settings $settings -Description 'Inicia o DEVHUB OS no logon' -Force | Out-Null
  Write-Host 'Autostart instalado como tarefa agendada "DEVHUB".'
} catch {
  Write-Host "Tarefa agendada recusada ($($_.Exception.Message)). Usando a pasta Inicializar."
  $startup = [Environment]::GetFolderPath('Startup')
  $shell = New-Object -ComObject WScript.Shell
  $lnk = $shell.CreateShortcut((Join-Path $startup 'DEVHUB.lnk'))
  $lnk.TargetPath = 'wscript.exe'
  $lnk.Arguments = "`"$vbs`""
  $lnk.WorkingDirectory = $root
  $lnk.Save()
  Write-Host 'Autostart instalado como atalho na pasta Inicializar.'
}
Write-Host "Para abrir agora: wscript `"$vbs`""
