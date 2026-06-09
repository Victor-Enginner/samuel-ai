import sys, os, subprocess
sys.path.insert(0, os.path.dirname(__file__))
from _base import ok, err

# Tenta abrir o Kiro IDE
paths = [
    r"C:\Users\Victor Ads\AppData\Local\Programs\Kiro\Kiro.exe",
    r"C:\Program Files\Kiro\Kiro.exe",
]

opened = False
for path in paths:
    if os.path.exists(path):
        subprocess.Popen([path])
        ok(f"Kiro IDE aberto.")
        opened = True
        break

if not opened:
    # Tenta via comando
    try:
        subprocess.Popen(["kiro"], shell=True)
        ok("Kiro iniciado.")
    except:
        # Fallback: abre o site
        import webbrowser
        webbrowser.open("https://kiro.dev")
        ok("Kiro não encontrado localmente. Abrindo site do Kiro.")
