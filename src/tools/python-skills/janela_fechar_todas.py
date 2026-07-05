import sys, os, subprocess
sys.path.insert(0, os.path.dirname(__file__))
from _base import ok, err, args_in

args = args_in()
programa = args.get("programa", "").lower().strip()

# Mapa de nomes comuns para nome do processo no Windows
PROCESS_MAP = {
    "chrome": "chrome", "google chrome": "chrome",
    "firefox": "firefox",
    "edge": "msedge", "microsoft edge": "msedge",
    "brave": "brave",
    "navegador": "chrome",
    "notepad": "notepad", "bloco de notas": "notepad",
    "word": "winword", "excel": "excel", "powerpoint": "powerpnt",
    "vscode": "code", "vs code": "code",
    "spotify": "spotify",
    "discord": "discord",
    "explorer": "explorer",
}

if not programa:
    err("Informe o programa a fechar. Exemplo: fechar todas janelas do Chrome")

processo = PROCESS_MAP.get(programa, programa)

ps = f"""
$procs = Get-Process -Name '{processo}' -ErrorAction SilentlyContinue
$count = $procs.Count
if ($count -eq 0) {{ Write-Output 'nenhum' }} else {{
    $procs | Stop-Process -Force
    Write-Output "fechou:$count"
}}
"""

try:
    result = subprocess.run(["powershell", "-Command", ps], capture_output=True, text=True, timeout=10)
    out = result.stdout.strip()
    if "fechou:" in out:
        n = out.split("fechou:")[-1]
        ok(f"{n} janela(s) de '{programa}' fechada(s).")
    elif out == "nenhum":
        ok(f"Nenhuma janela de '{programa}' estava aberta.")
    else:
        ok(f"Comando executado para '{programa}'.")
except Exception as e:
    err(f"Erro ao fechar '{programa}': {e}")
