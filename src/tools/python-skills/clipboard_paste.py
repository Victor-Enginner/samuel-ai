import sys, os, subprocess
sys.path.insert(0, os.path.dirname(__file__))
from _base import ok, err

try:
    result = subprocess.run(
        ["powershell", "-Command", "Get-Clipboard"],
        capture_output=True, text=True, timeout=5
    )
    content = result.stdout.strip()
    ok(f"Área de transferência contém: {content}", content=content)
except Exception as e:
    err(f"Erro ao ler clipboard: {e}")
