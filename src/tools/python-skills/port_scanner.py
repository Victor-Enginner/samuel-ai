import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _base import ok, err, args_in
import socket
import json

def scan_ports(host='127.0.0.1', ports=None, timeout=0.5):
    if ports is None:
        # Portas comuns para auditoria local
        ports = [21,22,23,25,53,80,110,135,139,143,443,445,
                 3306,3389,5432,5900,6379,8080,8443,27017]
    open_ports = []
    for port in ports:
        try:
            with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
                s.settimeout(timeout)
                result = s.connect_ex((host, port))
                if result == 0:
                    try:
                        service = socket.getservbyport(port)
                    except OSError:
                        service = 'desconhecido'
                    open_ports.append({'port': port, 'service': service})
        except Exception:
            pass
    return open_ports

args = args_in()
host  = args.get('host', '127.0.0.1')
ports = args.get('ports', None)

try:
    open_ports = scan_ports(host, ports)
    if open_ports:
        summary = ', '.join(f"{p['port']}/{p['service']}" for p in open_ports)
        ok(f"{len(open_ports)} porta(s) abertas em {host}: {summary}",
           host=host, open_ports=open_ports, count=len(open_ports))
    else:
        ok(f"Nenhuma porta aberta encontrada em {host} nas portas comuns.",
           host=host, open_ports=[], count=0)
except Exception as e:
    err(f"Erro no scan: {str(e)}")
