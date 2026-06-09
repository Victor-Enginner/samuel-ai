import sys, os, subprocess
sys.path.insert(0, os.path.dirname(__file__))
from _base import ok, err

paths = [
    os.path.expandvars(r"%APPDATA%\Spotify\Spotify.exe"),
    os.path.expandvars(r"%LOCALAPPDATA%\Microsoft\WindowsApps\Spotify.exe"),
]

for path in paths:
    if os.path.exists(path):
        subprocess.Popen([path])
        ok("Spotify aberto.")
        raise SystemExit

try:
    subprocess.Popen(["spotify"], shell=True)
    ok("Spotify iniciado.")
except:
    import webbrowser
    webbrowser.open("https://open.spotify.com")
    ok("Spotify Web aberto no navegador.")
