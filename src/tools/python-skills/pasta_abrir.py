import sys, os, subprocess
sys.path.insert(0, os.path.dirname(__file__))
from _base import ok, err, args_in

args = args_in()
pasta = args.get("pasta", "").strip()

if not pasta:
    err("Informe o nome da pasta. Exemplo: abra a pasta Downloads")

# Aliases para pastas comuns do Windows
PASTA_MAP = {
    "downloads": os.path.expanduser("~/Downloads"),
    "documentos": os.path.expanduser("~/Documents"),
    "documents": os.path.expanduser("~/Documents"),
    "desktop": os.path.expanduser("~/Desktop"),
    "área de trabalho": os.path.expanduser("~/Desktop"),
    "area de trabalho": os.path.expanduser("~/Desktop"),
    "imagens": os.path.expanduser("~/Pictures"),
    "pictures": os.path.expanduser("~/Pictures"),
    "músicas": os.path.expanduser("~/Music"),
    "musicas": os.path.expanduser("~/Music"),
    "videos": os.path.expanduser("~/Videos"),
    "vídeos": os.path.expanduser("~/Videos"),
    "temp": os.environ.get("TEMP", "C:\\Temp"),
    "system32": "C:\\Windows\\System32",
    "program files": "C:\\Program Files",
}

pasta_lower = pasta.lower()
caminho = PASTA_MAP.get(pasta_lower, pasta)

# Se não é um caminho absoluto reconhecido, tenta resolver relativo ao home
if not os.path.isabs(caminho):
    home = os.path.expanduser("~")
    candidatos = [
        caminho,
        os.path.join(home, caminho),
        os.path.join(home, "Desktop", caminho),
        os.path.join(home, "Documents", caminho),
    ]
    caminho = next((c for c in candidatos if os.path.exists(c)), caminho)

if not os.path.exists(caminho):
    err(f"Pasta '{pasta}' não encontrada. Tente informar o caminho completo.")

try:
    subprocess.Popen(["explorer", caminho])
    ok(f"Pasta '{pasta}' aberta no Explorer.")
except Exception as e:
    err(f"Erro ao abrir pasta: {e}")
