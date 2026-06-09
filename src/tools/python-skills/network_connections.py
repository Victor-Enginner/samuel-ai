import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _base import ok, err, args_in
import subprocess
import re

def get_connections():
    try:
        out = subprocess.check_output(
            ['netstat', '-ano'],
            timeout=10, text=True, stderr=subprocess.DEVNULL
        )
    except Exception as e:
        return None, str(e)

    connections = []
    for line in out.splitlines():
        parts = line.split()
        if len(parts) < 5 or parts[0] not in ('TCP', 'UDP'):
            continue
        proto      = parts[0]
        local      = parts[1]
        remote     = parts[2] if proto == 'TCP' else '*'
        state      = parts[3] if proto == 'TCP' else 'STATELESS'
        pid        = parts[-1]
        connections.append({
            'proto':  proto,
            'local':  local,
            'remote': remote,
            'state':  state,
            'pid':    pid,
        })

    return connections, None

args = args_in()
state_filter = args.get('state', None)  # ex: 'ESTABLISHED', 'LISTENING'

connections, error = get_connections()
if error:
    err(f"Erro ao listar conexões: {error}")

if state_filter:
    connections = [c for c in connections if c['state'].upper() == state_filter.upper()]

# Resumo
established = [c for c in connections if c['state'] == 'ESTABLISHED']
listening    = [c for c in connections if c['state'] == 'LISTENING']
external     = [c for c in established if not c['remote'].startswith(('127.', '0.0.0.0', '[::'))]

summary = (
    f"{len(connections)} conexões totais — "
    f"{len(established)} estabelecidas, "
    f"{len(listening)} ouvindo, "
    f"{len(external)} externas"
)

ok(summary,
   total=len(connections),
   established=len(established),
   listening=len(listening),
   external_count=len(external),
   external_connections=external[:20],
   all_connections=connections[:50])
