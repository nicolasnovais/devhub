$root = Split-Path -Parent $PSScriptRoot
try { Unregister-ScheduledTask -TaskName 'DEVHUB' -Confirm:$false -ErrorAction Stop; Write-Host 'Tarefa "DEVHUB" removida.' } catch { Write-Host "Nenhuma tarefa 'DEVHUB' encontrada ($($_.Exception.Message))." }
$lnk = Join-Path ([Environment]::GetFolderPath('Startup')) 'DEVHUB.lnk'
if (Test-Path $lnk) { Remove-Item $lnk -Confirm:$false; Write-Host 'Atalho da pasta Inicializar removido.' }
$vbs = Join-Path $root 'data\launch.vbs'
if (Test-Path $vbs) { Remove-Item $vbs -Confirm:$false }
Write-Host 'Autostart desativado.'
