"""
TTS via Coqui XTTS v2 — qualidade humana real, 100% local

Instalar: pip install TTS
Modelo:   ~1.8GB (baixado automaticamente na primeira vez)

Vozes PT-BR disponíveis no modelo base:
  Gilberto Mathias  — masculino, natural
  Ana Florence      — feminino, expressivo
  Claribel Dervla   — feminino, claro
  Daisy Studious    — feminino, articulado

Uso: python tts_xtts.py "texto" "speaker" "output.wav"
"""

import sys, os

MODEL_NAME = "tts_models/multilingual/multi-dataset/xtts_v2"

# Cache local para evitar re-download
CACHE_DIR = os.path.join(
    os.path.dirname(os.path.abspath(__file__)), "..", "..", "data", "models", "xtts"
)
os.makedirs(CACHE_DIR, exist_ok=True)

# Mapeamento de aliases para speaker names reais do XTTS v2
SPEAKER_ALIASES = {
    "xtts-samuel":    "Gilberto Mathias",
    "xtts-jarvis":    "Gilberto Mathias",
    "xtts-ana":       "Ana Florence",
    "xtts-thalita":   "Ana Florence",
    "Gilberto Mathias": "Gilberto Mathias",
    "Ana Florence":     "Ana Florence",
    "Claribel Dervla":  "Claribel Dervla",
    "Daisy Studious":   "Daisy Studious",
}

_model = None

def get_model():
    global _model
    if _model is not None:
        return _model
    os.environ["COQUI_TOS_AGREED"] = "1"  # aceita termos automaticamente
    from TTS.api import TTS
    print("LOADING_MODEL", flush=True)
    _model = TTS(MODEL_NAME, progress_bar=False, gpu=False)
    return _model

def generate(text, speaker="Gilberto Mathias", language="pt", output_path="output.wav",
             speaker_wav=None):
    """
    Gera áudio com XTTS v2.
    speaker_wav: caminho para arquivo de referência (voice cloning, 6-30s)
    """
    model = get_model()
    kwargs = dict(text=text, language=language, file_path=output_path)

    if speaker_wav and os.path.exists(speaker_wav):
        kwargs["speaker_wav"] = speaker_wav
    else:
        kwargs["speaker"] = SPEAKER_ALIASES.get(speaker, speaker)

    model.tts_to_file(**kwargs)
    return output_path

if __name__ == "__main__":
    text    = sys.argv[1] if len(sys.argv) > 1 else "Olá, sou o Samuel."
    speaker = sys.argv[2] if len(sys.argv) > 2 else "Gilberto Mathias"
    output  = sys.argv[3] if len(sys.argv) > 3 else "output.wav"
    ref_wav = sys.argv[4] if len(sys.argv) > 4 else None

    try:
        path = generate(text, speaker, "pt", output, ref_wav)
        print(f"OK:{path}", flush=True)
    except ImportError:
        import json
        print(json.dumps({
            "error":   "Coqui TTS não instalado.",
            "install": "pip install TTS",
        }), file=sys.stderr)
        sys.exit(1)
    except Exception as e:
        import sys
        print(f"ERROR:{e}", file=sys.stderr)
        sys.exit(1)
