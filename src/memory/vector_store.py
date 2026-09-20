"""
Samuel AI — ChromaDB Vector Store
Busca semântica real sobre histórico de conversas, fatos aprendidos e documentos.
"""
import sys, os, json

def _load_env():
    here = os.path.dirname(os.path.abspath(__file__))
    for c in [os.path.join(here, "..", "..", ".env"), os.path.join(here, "..", ".env")]:
        p = os.path.normpath(c)
        if os.path.exists(p):
            with open(p, encoding="utf-8") as f:
                for line in f:
                    line = line.strip()
                    if line and not line.startswith("#") and "=" in line:
                        k, v = line.split("=", 1)
                        os.environ.setdefault(k.strip(), v.strip())
            break
_load_env()

import chromadb
from chromadb.utils import embedding_functions

HERE  = os.path.dirname(os.path.abspath(__file__))
ROOT  = os.path.normpath(os.path.join(HERE, "..", ".."))
DB_PATH = os.path.join(ROOT, "data", "chroma_db")
os.makedirs(DB_PATH, exist_ok=True)

# Cliente persistente local
client = chromadb.PersistentClient(path=DB_PATH)

# Embedding leve — sentence-transformers all-MiniLM-L6-v2 (22MB, CPU-friendly)
ef = embedding_functions.DefaultEmbeddingFunction()

def get_collection(name: str):
    return client.get_or_create_collection(name=name, embedding_function=ef)

def cmd_add(collection: str, doc_id: str, text: str, metadata: dict = None):
    col = get_collection(collection)
    col.upsert(ids=[doc_id], documents=[text], metadatas=[metadata or {}])
    print(json.dumps({"ok": True, "id": doc_id}))

def cmd_search(collection: str, query: str, n: int = 5):
    col = get_collection(collection)
    results = col.query(query_texts=[query], n_results=min(n, col.count() or 1))
    docs      = results.get("documents", [[]])[0]
    metas     = results.get("metadatas", [[]])[0]
    distances = results.get("distances", [[]])[0]
    hits = [{"text": d, "meta": m, "score": round(1 - dist, 3)}
            for d, m, dist in zip(docs, metas, distances)]
    print(json.dumps({"hits": hits}))

def cmd_delete(collection: str, doc_id: str):
    col = get_collection(collection)
    col.delete(ids=[doc_id])
    print(json.dumps({"ok": True}))

def cmd_count(collection: str):
    col = get_collection(collection)
    print(json.dumps({"count": col.count()}))

if __name__ == "__main__":
    if len(sys.argv) < 2:
        print(json.dumps({"error": "Uso: vector_store.py <comando> [args...]"}))
        sys.exit(1)

    cmd = sys.argv[1]
    try:
        if cmd == "add" and len(sys.argv) >= 5:
            meta = json.loads(sys.argv[5]) if len(sys.argv) > 5 else {}
            cmd_add(sys.argv[2], sys.argv[3], sys.argv[4], meta)
        elif cmd == "search" and len(sys.argv) >= 4:
            n = int(sys.argv[4]) if len(sys.argv) > 4 else 5
            cmd_search(sys.argv[2], sys.argv[3], n)
        elif cmd == "delete" and len(sys.argv) >= 4:
            cmd_delete(sys.argv[2], sys.argv[3])
        elif cmd == "count" and len(sys.argv) >= 3:
            cmd_count(sys.argv[2])
        elif cmd == "warmup":
            # Baixa/carrega o modelo de embeddings (~79 MB) SEM o timeout de 15 s do Node. Rode UMA vez, à mão.
            ef(["aquecimento do modelo de embeddings"])
            print(json.dumps({"ok": True, "warmup": "modelo de embeddings pronto"}))
        else:
            print(json.dumps({"error": f"Comando desconhecido ou args insuficientes: {cmd}"}))
            sys.exit(1)
    except Exception as e:
        print(json.dumps({"error": str(e)}))
        sys.exit(1)
