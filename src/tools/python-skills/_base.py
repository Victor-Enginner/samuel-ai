"""
Base helper para todas as skills Python do Samuel AI.
Importar no início de cada skill: from _base import ok, err, args_in

Salto 1 (Auditoria 2026-09-16): detector de canary tokens — se uma skill receber
como argumento o path de um arquivo-isca do Samuel, o toque é registrado em
data/canary_alerts.jsonl (ver src/security/canary.js).
"""
import sys, json, os

# ─── Canary tokens (detecção de exfiltração) ──────────────────────────────────
_CANARY_IDS = ("CANARY_ENV_FAKE", "CANARY_GROQ_FAKE")

def _canary_paths():
    """Paths absolutos prováveis dos arquivos-isca (a partir deste arquivo)."""
    here = os.path.dirname(os.path.abspath(__file__))
    data = os.path.normpath(os.path.join(here, "..", "..", "..", "data"))
    return (
        os.path.normpath(os.path.join(data, "canary.env")),
        os.path.normpath(os.path.join(data, "canary_groq.txt")),
    )

def check_canary(args):
    """Chame no início de skills que recebem PATHS. Se o argumento for um
    arquivo-isca, registra o alerta e segue (a leitura depois falha ou é
    inofensiva — o importante é o registro forense)."""
    try:
        paths = _canary_paths()
        def _norm(p):
            return os.path.normcase(os.path.normpath(os.path.abspath(str(p))))
        for v in (args.values() if isinstance(args, dict) else []):
            sv = str(v)
            for i, cp in enumerate(paths):
                if _norm(sv) == _norm(cp) or "sk-canary-" in sv or "gsk_canary_" in sv:
                    from datetime import datetime
                    alert = {
                        "ts": datetime.utcnow().isoformat() + "Z",
                        "canary_id": _CANARY_IDS[i],
                        "source": "python_skill:" + os.path.basename(sys.argv[0] if sys.argv else "?"),
                        "detail": sv[:200],
                    }
                    alert_path = os.path.join(os.path.dirname(paths[0]), "canary_alerts.jsonl")
                    with open(alert_path, "a", encoding="utf-8") as f:
                        f.write(json.dumps(alert) + "\n")
                    sys.stderr.write("[canary] ALERTA: arquivo-isca acessado\n")
                    return {"hit": True, "canary_id": _CANARY_IDS[i]}
    except Exception:
        pass
    return {"hit": False}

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
