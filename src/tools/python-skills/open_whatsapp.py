import sys, os, subprocess
sys.path.insert(0, os.path.dirname(__file__))
from _base import ok

paths = [
    os.path.expandvars(r"%LOCALAPPDATA%\WhatsApp\WhatsApp.exe"),
    os.path.expandvars(r"%APPDATA%\WhatsApp\WhatsApp.exe"),
]

for path in paths:
    if os.path.exists(path):
        subprocess.Popen([path])
        ok("WhatsApp aberto.")
        raise SystemExit

import webbrowser
webbrowser.open("https://web.whatsapp.com")
ok("WhatsApp Web aberto no navegador.")
