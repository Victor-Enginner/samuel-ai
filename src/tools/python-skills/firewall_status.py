import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _base import ok, err, args_in
import subprocess
import json

def get_firewall_status():
    result = {}

    # Status dos 3 perfis via PowerShell
    ps_cmd = (
        "Get-NetFirewallProfile | "
        "Select-Object Name,Enabled,DefaultInboundAction,DefaultOutboundAction | "
        "ConvertTo-Json"
    )
    try:
        out = subprocess.check_output(
            ['powershell', '-NoProfile', '-Command', ps_cmd],
            timeout=10, text=True, stderr=subprocess.DEVNULL
        )
        profiles = json.loads(out)
        if isinstance(profiles, dict):
            profiles = [profiles]
        result['profiles'] = [
            {
                'name':     p.get('Name', '?'),
                'enabled':  bool(p.get('Enabled')),
                'inbound':  'Block' if p.get('DefaultInboundAction') == 4 else 'Allow',
                'outbound': 'Block' if p.get('DefaultOutboundAction') == 4 else 'Allow',
            }
            for p in profiles
        ]
    except Exception as e:
        result['profiles'] = []
        result['profile_error'] = str(e)

    # Regras de entrada ativas
    try:
        rules_cmd = (
            "Get-NetFirewallRule -Direction Inbound -Enabled True -Action Allow | "
            "Select-Object DisplayName,Profile | "
            "Sort-Object DisplayName | "
            "Select-Object -First 20 | "
            "ConvertTo-Json"
        )
        out2 = subprocess.check_output(
            ['powershell', '-NoProfile', '-Command', rules_cmd],
            timeout=10, text=True, stderr=subprocess.DEVNULL
        )
        rules = json.loads(out2)
        if isinstance(rules, dict):
            rules = [rules]
        result['inbound_allow_rules_sample'] = [r.get('DisplayName', '?') for r in rules]
    except Exception:
        result['inbound_allow_rules_sample'] = []

    return result

try:
    status = get_firewall_status()
    profiles = status.get('profiles', [])
    all_on = all(p['enabled'] for p in profiles)

    summary_parts = []
    for p in profiles:
        state = 'ATIVO' if p['enabled'] else 'INATIVO'
        summary_parts.append(f"{p['name']}: {state}")
    summary = ' | '.join(summary_parts) if summary_parts else 'Não foi possível ler perfis'

    ok(f"Firewall Windows — {summary}", **status, all_profiles_enabled=all_on)
except Exception as e:
    err(f"Erro ao verificar firewall: {str(e)}")
