import sys, os, subprocess
sys.path.insert(0, os.path.dirname(__file__))
from _base import ok, err, args_in
from datetime import datetime

args = args_in()
texto = args.get("texto", args.get("nota", args.get("mensagem", ""))).strip()

if not texto:
    err("Informe o texto da nota. Exemplo: anote comprar pão amanhã")

desktop = os.path.expanduser("~/Desktop")
os.makedirs(desktop, exist_ok=True)

# Nome do arquivo com data/hora para não sobrescrever notas anteriores
agora = datetime.now()
nome_arquivo = f"nota_{agora.strftime('%Y%m%d_%H%M%S')}.txt"
caminho = os.path.join(desktop, nome_arquivo)

conteudo = f"[{agora.strftime('%d/%m/%Y %H:%M')}]\n{texto}\n"

try:
    with open(caminho, "w", encoding="utf-8") as f:
        f.write(conteudo)
    # Abre o arquivo no bloco de notas para o usuário ver
    subprocess.Popen(["notepad", caminho])
    ok(f"Nota salva na área de trabalho: {nome_arquivo}", caminho=caminho)
except Exception as e:
    err(f"Erro ao criar nota: {e}")
