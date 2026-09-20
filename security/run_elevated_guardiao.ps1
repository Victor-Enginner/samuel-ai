# Wrapper: roda o bloquear_c2.ps1 e salva o output em log
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$log = Join-Path $scriptDir "guardiao_resultado.log"

"=== GUARDIAO - execucao elevada - $(Get-Date) ===" | Out-File $log -Encoding utf8

& (Join-Path $scriptDir "bloquear_c2.ps1") *>&1 | Tee-Object -FilePath $log -Append

"" | Out-File $log -Append
"=== FIM - $(Get-Date) ===" | Out-File $log -Append
Start-Sleep -Seconds 10
