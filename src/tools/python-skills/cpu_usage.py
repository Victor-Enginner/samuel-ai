import sys, os, subprocess
sys.path.insert(0, os.path.dirname(__file__))
from _base import ok, err

try:
    result = subprocess.run(
        ["powershell", "-Command",
         "Get-CimInstance Win32_Processor | Select-Object -ExpandProperty LoadPercentage"],
        capture_output=True, text=True, timeout=10
    )
    cpu = result.stdout.strip()
    ok(f"Uso de CPU: {cpu}%", cpu_percent=int(cpu) if cpu.isdigit() else 0)
except Exception as e:
    err(f"Erro ao obter CPU: {e}")