# =====================================================================
# GUARDIAO - Bloqueio de IPs/dominios maliciosos (Windows)
# IOCs do incidente C2 de 2026-08-14 (relatorio-c2-51.77.132.82.md)
#
# Uso (PowerShell COMO ADMINISTRADOR):
#   powershell -ExecutionPolicy Bypass -File .\bloquear_c2.ps1
#   powershell -ExecutionPolicy Bypass -File .\bloquear_c2.ps1 -BloquearPortas
#
# O que faz:
#   1. Firewall: bloqueia TODO trafego (in/out) dos IPs em data/malicious-ips.txt
#   2. Hosts: aponta os dominios DGA do XMRig para 0.0.0.0
#   3. (opcional -BloquearPortas): bloqueia saida nas portas 9100/9600
#      (9100 tambem e porta de impressora JetDirect - so use se nao
#      imprimir em rede)
# Idempotente: pode rodar quantas vezes quiser.
# OBS: arquivo propositalmente SEM acentos (PowerShell 5.1 le como ANSI).
# =====================================================================

param(
    [switch]$BloquearPortas
)

$ErrorActionPreference = "Continue"
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ipsFile   = Join-Path $scriptDir "data\malicious-ips.txt"

# --- 0. Checar admin ---
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
           ).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
    Write-Host "ERRO: rode como Administrador (clique direito no PowerShell -> Executar como Administrador)" -ForegroundColor Red
    exit 1
}

Write-Host "=== GUARDIAO - aplicando bloqueios ===" -ForegroundColor Cyan

# --- 1. Firewall: IPs da lista ---
$ips = Get-Content $ipsFile | Where-Object { $_ -and $_ -notmatch '^\s*#' }
foreach ($ip in $ips) {
    $name = "GUARDIAO-BLOCK-$ip"
    if (Get-NetFirewallRule -DisplayName $name -ErrorAction SilentlyContinue) {
        Write-Host "[firewall] $ip ja bloqueado" -ForegroundColor DarkGray
        continue
    }
    New-NetFirewallRule -DisplayName $name -Direction Outbound -RemoteAddress $ip -Action Block | Out-Null
    New-NetFirewallRule -DisplayName $name -Direction Inbound  -RemoteAddress $ip -Action Block | Out-Null
    Write-Host "[firewall] $ip BLOQUEADO (in+out)" -ForegroundColor Green
}

# --- 2. Hosts: dominios DGA do XMRig ---
$domains = @(
    "hfhlty7nkvr3ynxfpjj54df.com",   # DGA 1 (tria.ge sample 49390a5c...)
    "norm4vv75nkcbkdr4ol.com"        # DGA 2
)
$hostsPath = "$env:SystemRoot\System32\drivers\etc\hosts"
$hostsNow  = Get-Content $hostsPath -Raw -ErrorAction SilentlyContinue
if (-not $hostsNow) { $hostsNow = "" }
foreach ($d in $domains) {
    if ($hostsNow -match [regex]::Escape($d)) {
        Write-Host "[hosts] $d ja bloqueado" -ForegroundColor DarkGray
    } else {
        Add-Content -Path $hostsPath -Value "0.0.0.0 $d" -ErrorAction Stop
        Write-Host "[hosts] $d -> 0.0.0.0" -ForegroundColor Green
    }
}

# --- 3. (opcional) Portas do C2 / mining proxy ---
if ($BloquearPortas) {
    foreach ($port in 9100, 9600) {
        $name = "GUARDIAO-BLOCK-OUT-PORT-$port"
        if (Get-NetFirewallRule -DisplayName $name -ErrorAction SilentlyContinue) {
            Write-Host "[firewall] porta $port ja bloqueada" -ForegroundColor DarkGray
            continue
        }
        New-NetFirewallRule -DisplayName $name -Direction Outbound `
            -Protocol TCP -RemotePort $port -Action Block | Out-Null
        Write-Host "[firewall] saida TCP $port BLOQUEADA" -ForegroundColor Green
    }
}

Write-Host ""
Write-Host "=== Resumo ===" -ForegroundColor Cyan
Get-NetFirewallRule -DisplayName "GUARDIAO-*" -ErrorAction SilentlyContinue |
    Group-Object DisplayName | Select-Object Name, Count | Format-Table -AutoSize
Write-Host "Concluido. Para reverter uma regra: Remove-NetFirewallRule -DisplayName 'GUARDIAO-BLOCK-51.77.132.82'" -ForegroundColor Yellow
