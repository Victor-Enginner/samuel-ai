import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _base import ok, err, args_in
import subprocess
import json

# Nomes de processos frequentemente associados a malware/RATs
SUSPICIOUS_NAMES = {
    'mimikatz', 'meterpreter', 'nc.exe', 'ncat', 'psexec',
    'procdump', 'lazagne', 'wce.exe', 'pwdump', 'fgdump',
    'nbtscan', 'winpeas', 'linpeas', 'rubeus', 'bloodhound',
    'cobaltstrike', 'beacon', 'empire', 'powersploit',
    'netcat', 'nmap', 'masscan', 'responder',
}

def get_processes():
    ps_cmd = (
        "Get-Process | Select-Object Id,Name,CPU,WorkingSet,Path | ConvertTo-Json"
    )
    out = subprocess.check_output(
        ['powershell', '-NoProfile', '-Command', ps_cmd],
        timeout=15, text=True, stderr=subprocess.DEVNULL
    )
    procs = json.loads(out)
    if isinstance(procs, dict):
        procs = [procs]
    return procs

try:
    procs = get_processes()

    suspicious = []
    high_cpu   = []

    for p in procs:
        name = (p.get('Name') or '').lower()
        cpu  = p.get('CPU') or 0
        path = p.get('Path') or ''

        # Verifica nome suspeito
        if any(s in name for s in SUSPICIOUS_NAMES):
            suspicious.append({
                'name': p.get('Name'), 'pid': p.get('Id'),
                'cpu': cpu, 'path': path,
                'reason': 'nome suspeito',
            })

        # Verifica processo sem path (pode ser injetado)
        if cpu > 50 and not path:
            high_cpu.append({
                'name': p.get('Name'), 'pid': p.get('Id'),
                'cpu': round(cpu, 1), 'path': path or 'N/A',
                'reason': f'CPU alto ({round(cpu,1)}%) sem path visível',
            })

        # Processos rodando de temp/appdata (técnica comum de malware)
        elif path and any(d in path.lower() for d in ['\\temp\\', '\\tmp\\', 'appdata\\local\\temp']):
            suspicious.append({
                'name': p.get('Name'), 'pid': p.get('Id'),
                'cpu': cpu, 'path': path,
                'reason': 'executando de diretório temporário',
            })

    # Remove duplicatas
    seen = set()
    unique_suspicious = []
    for s in suspicious:
        key = (s['name'], s['pid'])
        if key not in seen:
            seen.add(key)
            unique_suspicious.append(s)

    alerts = unique_suspicious + high_cpu

    if alerts:
        names = ', '.join(a['name'] for a in alerts[:5])
        ok(f"{len(alerts)} processo(s) suspeito(s) encontrado(s): {names}",
           alerts=alerts, total_processes=len(procs))
    else:
        ok(f"Nenhum processo suspeito encontrado entre {len(procs)} processos ativos.",
           alerts=[], total_processes=len(procs))

except Exception as e:
    err(f"Erro ao analisar processos: {str(e)}")
