"""
Samuel AI — TTS Daemon (persistente)
Mantém o modelo Piper CARREGADO na memória entre as chamadas → elimina o overhead
de iniciar o Python + recarregar o modelo a cada frase (que deixava a voz lenta).
Também atende edge-tts (online backup).

Protocolo: stdin → JSON  |  stdout → OK:/path ou ERR:msg
"""
import sys, os, json, asyncio, re, wave

# Força UTF-8 em todo o processo (crítico no Windows com CP1252)
if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
if hasattr(sys.stderr, 'reconfigure'):
    sys.stderr.reconfigure(encoding='utf-8', errors='replace')
if hasattr(sys.stdin, 'reconfigure'):
    sys.stdin.reconfigure(encoding='utf-8', errors='replace')
os.environ.setdefault('PYTHONUTF8', '1')

_HERE  = os.path.dirname(os.path.abspath(__file__))
_ROOT  = os.path.join(_HERE, "..", "..")
_PIPER = os.path.normpath(os.path.join(_ROOT, "data", "piper"))

def _load_env():
    for c in [os.path.join(_HERE, "..", "..", ".env")]:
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

try:
    import edge_tts as _edge_tts
    _HAS_EDGE = True
except ImportError:
    _HAS_EDGE = False

VOICES = {
    # PT-BR — Piper ONNX (local, offline) — modelo fica CACHEADO na memória
    "faber":    { "engine": "piper", "model": "pt_BR-faber-medium"  },
    "cadu":     { "engine": "piper", "model": "pt_BR-cadu-medium"   },
    "jeff":     { "engine": "piper", "model": "pt_BR-jeff-medium"   },
    "edresson": { "engine": "piper", "model": "pt_BR-edresson-low"  },
    # PT-BR — edge-tts (online backup)
    "jarvis":   { "engine": "edge",  "voice": "pt-BR-AntonioNeural", "pitch": "-4Hz", "rate": "-8%" },
}

def normalize_ptbr(text):
    text = re.sub(r'[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]', '', text)
    text = re.sub(r'[ \t]+', ' ', text)
    text = re.sub(r'\n+', '. ', text)
    return text.strip()

# ─── Piper: modelo persistente em memória ─────────────────────────────────────
_piper_cache = {}

def _get_piper(model_name):
    if model_name not in _piper_cache:
        from piper import PiperVoice
        model_path = os.path.join(_PIPER, f"{model_name}.onnx")
        if not os.path.exists(model_path):
            raise RuntimeError(f"Modelo Piper não encontrado: {model_path}")
        _piper_cache[model_name] = PiperVoice.load(model_path)
    return _piper_cache[model_name]

def _piper(text, preset, output):
    voice_obj = _get_piper(preset["model"])
    chunks = list(voice_obj.synthesize(text))
    if not chunks:
        raise RuntimeError("Piper não gerou áudio")
    wav_out = output.rsplit(".", 1)[0] + ".wav"
    with wave.open(wav_out, "w") as wf:
        wf.setnchannels(chunks[0].sample_channels)
        wf.setsampwidth(chunks[0].sample_width)
        wf.setframerate(chunks[0].sample_rate)
        for c in chunks:
            wf.writeframes(c.audio_int16_bytes)
    return wav_out

async def _edge(text, preset, output):
    kwargs = {"voice": preset["voice"]}
    if preset.get("pitch"): kwargs["pitch"] = preset["pitch"]
    if preset.get("rate"):  kwargs["rate"]  = preset["rate"]
    await _edge_tts.Communicate(text, **kwargs).save(output)

async def handle(req):
    text   = normalize_ptbr(req.get("text", ""))
    voice  = req.get("voice", "faber").lower()
    output = req.get("output", "output.wav")

    if not text:
        print("ERR:texto vazio", flush=True)
        return

    preset = VOICES.get(voice) or {"engine": "edge", "voice": voice, "pitch": "+0Hz", "rate": "-3%"}

    try:
        if preset["engine"] == "piper":
            wav_out = _piper(text, preset, output)     # síncrono, modelo já quente
            print(f"OK:{wav_out}", flush=True)
        else:
            await _edge(text, preset, output)
            print(f"OK:{output}", flush=True)
    except Exception as e:
        print(f"ERR:{e}", flush=True)

def main():
    # READY PRIMEIRO (instantâneo) → o Node nunca dá timeout esperando o modelo carregar.
    # Em seguida pré-carrega a voz padrão; se chegar uma requisição durante a carga, ela
    # espera o modelo na fila (sem timeout) e depois sai rápida.
    print("READY", flush=True)

    default_voice = (os.environ.get("TTS_VOICE", "faber") or "faber").lower()
    preset = VOICES.get(default_voice)
    if preset and preset.get("engine") == "piper":
        try:
            _get_piper(preset["model"])
            print(f"INFO:piper {preset['model']} pré-carregado", flush=True)
        except Exception as e:
            print(f"INFO:warmup falhou: {e}", flush=True)

    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
        except Exception as e:
            print(f"ERR:JSON inválido: {e}", flush=True)
            continue
        asyncio.run(handle(req))

if __name__ == "__main__":
    main()
