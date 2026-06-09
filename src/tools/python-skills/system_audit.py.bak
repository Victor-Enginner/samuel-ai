import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _base import ok, err, args_in
import subprocess
import json

def run_ps(cmd, timeout=10):
    try:
        out = subprocess.check_output(
            ['powershell', '-NoProfile', '-Command', cmd],
            timeout=timeout, text=True, stderr=subprocess.DEVNULL
        )
        return out.strip()
    except Exception as e:
        return f'ERRO: {e}'

findings = []
score    = 100  # começa em 100, subtrai por cada problema

# ── 1. Windows Update ────────────────────────────────────────────────────────
wu = run_ps("(New-Object -ComObject Microsoft.Update.AutoUpdate).Results.LastInstallationSuccessDate")
if 'ERRO' in wu or not wu:
    findings.append({'type': 'warn', 'area': 'Windows Update', 'msg': 'Não foi possível verificar data do último update.'})
    score -= 5

# ── 2. Firewall ───────────────────────────────────────────────────────────────
fw = run_ps("(Get-NetFirewallProfile | Where-Object {$_.Enabled -eq $false} | Measure-Object).Count")
if fw.strip() != '0':
    findings.append({'type': 'critical', 'area': 'Firewall', 'msg': f'{fw.strip()} perfil(s) do firewall desativado(s).'})
    score -= 20

# ── 3. Antivírus ──────────────────────────────────────────────────────────────
av = run_ps("Get-MpComputerStatus | Select-Object -ExpandProperty AMServiceEnabled")
if av.strip().lower() != 'true':
    findings.append({'type': 'critical', 'area': 'Antivírus', 'msg': 'Windows Defender desativado.'})
    score -= 25

# ── 4. Atualizações de definição do Defender ─────────────────────────────────
av_age = run_ps("(New-TimeSpan -Start (Get-MpComputerStatus).AntivirusSignatureLastUpdated -End (Get-Date)).Days")
try:
    days = int(av_age.strip())
    if days > 7:
        findings.append({'type': 'warn', 'area': 'Antivírus', 'msg': f'Definições do Defender com {days} dias sem atualizar.'})
        score -= 10
except Exception:
    pass

# ── 5. UAC ────────────────────────────────────────────────────────────────────
uac = run_ps("(Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System').EnableLUA")
if uac.strip() != '1':
    findings.append({'type': 'critical', 'area': 'UAC', 'msg': 'Controle de Conta de Usuário (UAC) está desativado.'})
    score -= 20

# ── 6. Usuários com senha vazia ───────────────────────────────────────────────
empty_pw = run_ps(
    "Get-LocalUser | Where-Object {$_.PasswordRequired -eq $false -and $_.Enabled -eq $true} | "
    "Select-Object -ExpandProperty Name"
)
if empty_pw and 'ERRO' not in empty_pw:
    users = [u for u in empty_pw.splitlines() if u.strip()]
    if users:
        findings.append({'type': 'critical', 'area': 'Contas', 'msg': f'Usuário(s) sem senha: {", ".join(users)}'})
        score -= 15

# ── 7. Remote Desktop ─────────────────────────────────────────────────────────
rdp = run_ps("(Get-ItemProperty 'HKLM:\\System\\CurrentControlSet\\Control\\Terminal Server').fDenyTSConnections")
if rdp.strip() == '0':
    findings.append({'type': 'warn', 'area': 'RDP', 'msg': 'Remote Desktop (RDP) está habilitado — verifique se é intencional.'})
    score -= 10

# ── 8. Serviços de acesso remoto suspeitos ────────────────────────────────────
remote_svcs = run_ps(
    "Get-Service | Where-Object {$_.Status -eq 'Running' -and "
    "($_.Name -match 'telnet|vnc|ssh|ftp|teamviewer|anydesk')} | "
    "Select-Object Name,DisplayName | ConvertTo-Json"
)
if remote_svcs and 'ERRO' not in remote_svcs and remote_svcs.strip() not in ('', '[]', 'null'):
    try:
        svcs = json.loads(remote_svcs)
        if isinstance(svcs, dict): svcs = [svcs]
        names = [s.get('Name','?') for s in svcs]
        findings.append({'type': 'warn', 'area': 'Serviços Remotos', 'msg': f'Serviços de acesso remoto ativos: {", ".join(names)}'})
        score -= 5 * len(names)
    except Exception:
        pass

score = max(0, score)

# ── Classificação ─────────────────────────────────────────────────────────────
if score >= 85:   grade = 'BOM'
elif score >= 60: grade = 'REGULAR'
elif score >= 40: grade = 'RUIM'
else:             grade = 'CRITICO'

critical_count = sum(1 for f in findings if f['type'] == 'critical')
warn_count     = sum(1 for f in findings if f['type'] == 'warn')

summary = (
    f"Auditoria concluída — Score: {score}/100 ({grade}). "
    f"{critical_count} problema(s) crítico(s), {warn_count} aviso(s)."
)

ok(summary, score=score, grade=grade, findings=findings,
   critical=critical_count, warnings=warn_count)
