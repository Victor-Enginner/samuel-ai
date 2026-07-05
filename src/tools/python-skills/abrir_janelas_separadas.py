import sys, os, subprocess, time
sys.path.insert(0, os.path.dirname(__file__))
from _base import ok, err, args_in

args = args_in()
urls = args.get("urls", [])
sites = args.get("sites", urls)  # aceita ambos os nomes

if isinstance(sites, str):
    sites = [s.strip() for s in sites.split(",") if s.strip()]

if not sites:
    err("Informe as URLs. Exemplo: urls=['youtube.com', 'github.com']")

# Garante que cada URL tem protocolo
def normalizar(url):
    url = url.strip()
    if not url.startswith("http"):
        url = "https://" + url
    return url

sites = [normalizar(s) for s in sites]

# Chrome: --new-window abre cada URL em uma janela desagrupada
chrome_paths = [
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    os.path.expanduser(r"~\AppData\Local\Google\Chrome\Application\chrome.exe"),
]
chrome = next((p for p in chrome_paths if os.path.exists(p)), "chrome")

abertos = 0
erros = []
for url in sites:
    try:
        subprocess.Popen([chrome, "--new-window", url])
        abertos += 1
        time.sleep(0.8)  # pequena pausa entre janelas para não sobrecarregar
    except Exception as e:
        erros.append(f"{url}: {e}")

if abertos == 0:
    err("Não foi possível abrir nenhuma janela. Verifique se o Chrome está instalado.")

msg = f"{abertos} site(s) aberto(s) em janelas separadas."
if erros:
    msg += f" Erros: {'; '.join(erros)}"
ok(msg, abertos=abertos, sites=sites)
