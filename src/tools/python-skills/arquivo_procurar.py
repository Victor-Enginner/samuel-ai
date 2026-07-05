import sys, os, subprocess
sys.path.insert(0, os.path.dirname(__file__))
from _base import ok, err, args_in

args = args_in()
nome = args.get("nome", args.get("arquivo", "")).strip()
pasta = args.get("pasta", "").strip()

if not nome:
    err("Informe o nome do arquivo. Exemplo: procure o arquivo relatorio.pdf")

# Pasta de busca
PASTA_MAP = {
    "downloads": os.path.expanduser("~/Downloads"),
    "documentos": os.path.expanduser("~/Documents"),
    "documents": os.path.expanduser("~/Documents"),
    "desktop": os.path.expanduser("~/Desktop"),
    "área de trabalho": os.path.expanduser("~/Desktop"),
    "area de trabalho": os.path.expanduser("~/Desktop"),
    "imagens": os.path.expanduser("~/Pictures"),
}

if pasta:
    pasta_lower = pasta.lower()
    raiz = PASTA_MAP.get(pasta_lower, pasta)
    if not os.path.isabs(raiz):
        raiz = os.path.join(os.path.expanduser("~"), raiz)
else:
    raiz = os.path.expanduser("~")

if not os.path.exists(raiz):
    err(f"Pasta '{raiz}' não encontrada.")

encontrados = []
try:
    for dirpath, dirnames, filenames in os.walk(raiz):
        # Ignora pastas ocultas e node_modules
        dirnames[:] = [d for d in dirnames if not d.startswith('.') and d != 'node_modules']
        for f in filenames:
            if nome.lower() in f.lower():
                caminho_completo = os.path.join(dirpath, f)
                tamanho = os.path.getsize(caminho_completo)
                encontrados.append({"nome": f, "caminho": caminho_completo, "tamanho_kb": round(tamanho/1024, 1)})
        if len(encontrados) >= 20:
            break
except PermissionError:
    pass

if not encontrados:
    ok(f"Nenhum arquivo com '{nome}' encontrado em '{raiz}'.")
else:
    lista = ", ".join(f["caminho"] for f in encontrados[:5])
    ok(f"{len(encontrados)} arquivo(s) encontrado(s): {lista}", resultados=encontrados[:10])
