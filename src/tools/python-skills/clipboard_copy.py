import sys, os, subprocess
sys.path.insert(0, os.path.dirname(__file__))
from _base import ok, err, args_in

args = args_in()
text = args.get("text", "")

if not text:
    err("Forneça o texto para copiar. Ex: { \"text\": \"hello\" }")

# Usa PowerShell para copiar (sem dependência)
try:
    subprocess.run(
        ["powershell", "-Command", f"Set-Clipboard -Value '{text.replace(chr(39), chr(96))}'"],
        capture_output=True, timeout=5
    )
    ok(f"Texto copiado para a área de transferência.")
except Exception as e:
    err(f"Erro ao copiar: {e}")
