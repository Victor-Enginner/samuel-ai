"""
Base helper para todas as skills Python do Samuel AI.
Importar no início de cada skill: from _base import ok, err, args_in
"""
import sys, json, os

def args_in():
    """Lê os argumentos passados pelo runner JS."""
    if len(sys.argv) > 1:
        try:
            return json.loads(sys.argv[1])
        except:
            return {}
    return {}

def ok(message, **extra):
    """Retorna sucesso como JSON."""
    result = {"success": True, "message": message}
    result.update(extra)
    print(json.dumps(result, ensure_ascii=False))
    sys.exit(0)

def err(message):
    """Retorna erro como JSON."""
    print(json.dumps({"success": False, "error": message}, ensure_ascii=False))
    sys.exit(1)

def open_url(url):
    """Abre uma URL no navegador padrão."""
    import webbrowser
    webbrowser.open(url)
