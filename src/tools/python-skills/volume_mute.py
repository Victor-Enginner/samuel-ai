import sys, os, subprocess
sys.path.insert(0, os.path.dirname(__file__))
from _base import ok, err

ps = "$wsh = New-Object -ComObject WScript.Shell; $wsh.SendKeys([char]173)"
try:
    subprocess.run(["powershell", "-Command", ps], capture_output=True, timeout=5)
    ok("Volume mutado/desmutado.")
except Exception as e:
    err(f"Erro ao mutar: {e}")
