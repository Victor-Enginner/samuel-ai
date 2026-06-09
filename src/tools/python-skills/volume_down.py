import sys, os, subprocess
sys.path.insert(0, os.path.dirname(__file__))
from _base import ok, err, args_in

args = args_in()
steps = args.get("steps", 5)

ps = f"""
$wsh = New-Object -ComObject WScript.Shell
for ($i=0; $i -lt {steps}; $i++) {{
    $wsh.SendKeys([char]174)
}}
"""
try:
    subprocess.run(["powershell", "-Command", ps], capture_output=True, timeout=5)
    ok(f"Volume diminuído ({steps} passos).")
except Exception as e:
    err(f"Erro ao diminuir volume: {e}")
