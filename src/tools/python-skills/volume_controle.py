import sys, os, subprocess
sys.path.insert(0, os.path.dirname(__file__))
from _base import ok, err, args_in

args = args_in()
acao = args.get("acao", args.get("action", "")).lower().strip()
# passos de volume (cada passo = ~2% no Windows)
passos = int(args.get("passos", args.get("steps", 5)))

ACOES_AUMENTAR = {"aumentar", "aumenta", "sobe", "subir", "alto", "mais alto", "louder", "up"}
ACOES_DIMINUIR = {"diminuir", "diminui", "desce", "descer", "baixo", "mais baixo", "quieter", "down"}
ACOES_MUTE     = {"mute", "mutar", "silenciar", "silencia", "silencio", "quieto"}
ACOES_UNMUTE   = {"unmute", "desmutar", "dessilenciar", "dessilencia", "som"}

if acao in ACOES_AUMENTAR:
    tecla = "[char]175"
    msg = f"Volume aumentado ({passos} passos)."
elif acao in ACOES_DIMINUIR:
    tecla = "[char]174"
    msg = f"Volume diminuído ({passos} passos)."
elif acao in ACOES_MUTE:
    tecla = "[char]173"
    passos = 1
    msg = "Som silenciado."
elif acao in ACOES_UNMUTE:
    tecla = "[char]173"
    passos = 1
    msg = "Som reativado."
else:
    err(f"Ação desconhecida: '{acao}'. Use: aumentar, diminuir, mute ou unmute.")

ps = f"""
$wsh = New-Object -ComObject WScript.Shell
for ($i=0; $i -lt {passos}; $i++) {{
    $wsh.SendKeys({tecla})
}}
"""
try:
    subprocess.run(["powershell", "-Command", ps], capture_output=True, timeout=5)
    ok(msg)
except Exception as e:
    err(f"Erro ao controlar volume: {e}")
