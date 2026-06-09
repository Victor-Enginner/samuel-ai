import sys, os, subprocess
sys.path.insert(0, os.path.dirname(__file__))
from _base import ok, err, args_in

args = args_in()
folder = args.get("folder", "")

try:
    cmd = ["code"]
    if folder and os.path.exists(folder):
        cmd.append(folder)
    subprocess.Popen(cmd, shell=True)
    msg = f"VSCode aberto{' na pasta ' + folder if folder else ''}."
    ok(msg)
except Exception as e:
    err(f"Não consegui abrir o VSCode: {e}. Verifique se está instalado e no PATH.")
