import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _base import ok, err, args_in
import subprocess
import json
import socket

# DNS resolvers confiáveis conhecidos
TRUSTED_DNS = {
    '8.8.8.8':        'Google DNS',
    '8.8.4.4':        'Google DNS',
    '1.1.1.1':        'Cloudflare DNS',
    '1.0.0.1':        'Cloudflare DNS',
    '208.67.222.222': 'OpenDNS',
    '208.67.220.220': 'OpenDNS',
    '9.9.9.9':        'Quad9',
    '149.112.112.112':'Quad9',
}

def get_dns_servers():
    try:
        out = subprocess.check_output(
            ['powershell', '-NoProfile', '-Command',
             "Get-DnsClientServerAddress -AddressFamily IPv4 | "
             "Where-Object {$_.ServerAddresses.Count -gt 0} | "
             "Select-Object InterfaceAlias,ServerAddresses | ConvertTo-Json"],
            timeout=10, text=True, stderr=subprocess.DEVNULL
        )
        interfaces = json.loads(out)
        if isinstance(interfaces, dict):
            interfaces = [interfaces]
        servers = {}
        for iface in interfaces:
            alias = iface.get('InterfaceAlias', '?')
            addrs = iface.get('ServerAddresses', [])
            if isinstance(addrs, str):
                addrs = [addrs]
            servers[alias] = addrs
        return servers, None
    except Exception as e:
        return {}, str(e)

def test_dns_resolution():
    test_domains = ['google.com', 'microsoft.com']
    results = {}
    for domain in test_domains:
        try:
            ip = socket.gethostbyname(domain)
            results[domain] = ip
        except Exception as e:
            results[domain] = f'FALHA: {e}'
    return results

servers, error = get_dns_servers()
resolution     = test_dns_resolution()

findings  = []
all_trusted = True

for iface, addrs in servers.items():
    for addr in addrs:
        if addr in TRUSTED_DNS:
            findings.append({'interface': iface, 'dns': addr, 'provider': TRUSTED_DNS[addr], 'trusted': True})
        else:
            findings.append({'interface': iface, 'dns': addr, 'provider': 'Desconhecido / Personalizado', 'trusted': False})
            all_trusted = False

resolution_ok = all('FALHA' not in str(v) for v in resolution.values())

if error:
    summary = f"Erro ao ler servidores DNS: {error}"
elif not findings:
    summary = "Nenhum servidor DNS configurado encontrado."
elif not all_trusted:
    untrusted = [f['dns'] for f in findings if not f['trusted']]
    summary = f"DNS personalizado detectado: {', '.join(untrusted)} — verifique se é intencional."
else:
    summary = f"DNS configurado corretamente ({', '.join(set(f['provider'] for f in findings))})."

ok(summary,
   dns_servers=findings,
   resolution_test=resolution,
   resolution_ok=resolution_ok,
   all_trusted=all_trusted)
