import sys, os, subprocess
sys.path.insert(0, os.path.dirname(__file__))
from _base import ok, err, args_in

args = args_in()
steps = args.get("steps", 5)

# Usa PowerShell com SendKeys para aumentar volume
ps = f"""
$wsh = New-Object -ComObject WScript.Shell
for ($i=0; $i -lt {steps}; $i++) {{
    $wsh.SendKeys([char]175)
}}
"""
try:
    subprocess.run(["powershell", "-Command", ps], capture_output=True, timeout=5)
    ok(f"Volume aumentado ({steps} passos).")
except Exception as e:
    err(f"Erro ao aumentar volume: {e}")
