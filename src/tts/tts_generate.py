"""
Samuel AI — TTS Engine
Vozes PT-BR (Piper ONNX local, <1s) + edge-tts Antonio (online backup)

IMPORTANTE: texto sempre via --file (arquivo UTF-8) para evitar corrupção
de caracteres PT-BR (ç, ã, ão, é, etc.) no Windows com CP1252.
"""
import sys, os, asyncio, argparse

# ── Força UTF-8 em todo o processo ──────────────────────────────────────────
if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
if hasattr(sys.stderr, 'reconfigure'):
    sys.stderr.reconfigure(encoding='utf-8', errors='replace')
if hasattr(sys.stdin, 'reconfigure'):
    sys.stdin.reconfigure(encoding='utf-8', errors='replace')
os.environ.setdefault('PYTHONUTF8', '1')
os.environ.setdefault('PYTHONIOENCODING', 'utf-8')

def _load_env():
    here = os.path.dirname(os.path.abspath(__file__))
    for candidate in [
        os.path.join(here, "..", "..", ".env"),
        os.path.join(here, "..", ".env"),
        os.path.join(here, ".env"),
    ]:
        path = os.path.normpath(candidate)
        if os.path.exists(path):
            with open(path, encoding="utf-8") as f:
                for line in f:
                    line = line.strip()
                    if line and not line.startswith("#") and "=" in line:
                        k, v = line.split("=", 1)
                        os.environ.setdefault(k.strip(), v.strip())
            break
_load_env()

_HERE  = os.path.dirname(os.path.abspath(__file__))
_ROOT  = os.path.join(_HERE, "..", "..")
_PIPER = os.path.normpath(os.path.join(_ROOT, "data", "piper"))

# ─── Catálogo de vozes ────────────────────────────────────────────────────────

VOICES = {
    # PT-BR — Piper ONNX (local, offline, <1s em CPU)
    "faber":    { "engine": "piper", "model": "pt_BR-faber-medium"   },
    "cadu":     { "engine": "piper", "model": "pt_BR-cadu-medium"    },
    "jeff":     { "engine": "piper", "model": "pt_BR-jeff-medium"    },
    "edresson": { "engine": "piper", "model": "pt_BR-edresson-low"   },
    # PT-BR — edge-tts (online, backup)
    "jarvis":   { "engine": "edge",  "voice": "pt-BR-AntonioNeural", "pitch": "-4Hz", "rate": "-8%" },
}

# ─── Normalização de texto para PT-BR ────────────────────────────────────────
# Segunda linha de defesa: o Node.js já limpou, mas garantimos aqui também.

def normalize_ptbr(text):
    import re
    # Remove caracteres de controle (exceto newline e tab)
    text = re.sub(r'[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]', '', text)
    # Normaliza espaços
    text = re.sub(r'[ \t]+', ' ', text)
    text = re.sub(r'\n+', '. ', text)
    return text.strip()

# ─── Engine: Piper TTS ───────────────────────────────────────────────────────

_piper_cache = {}

def _piper(text, preset, output):
    from piper import PiperVoice
    import wave

    model_name = preset["model"]
    model_path = os.path.join(_PIPER, f"{model_name}.onnx")

    if not os.path.exists(model_path):
        raise RuntimeError(f"Modelo Piper não encontrado: {model_path}")

    if model_name not in _piper_cache:
        _piper_cache[model_name] = PiperVoice.load(model_path)
    voice_obj = _piper_cache[model_name]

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

# ─── Engine: edge-tts ────────────────────────────────────────────────────────

async def _edge(text, preset, output):
    import edge_tts
    kwargs = {"voice": preset["voice"]}
    if preset.get("pitch"): kwargs["pitch"] = preset["pitch"]
    if preset.get("rate"):  kwargs["rate"]  = preset["rate"]
    await edge_tts.Communicate(text, **kwargs).save(output)

# ─── Main ────────────────────────────────────────────────────────────────────

async def main():
    parser = argparse.ArgumentParser()
    # Modo novo: --file (recomendado, evita corrupção de encoding no Windows)
    parser.add_argument('--file',   help='Caminho para arquivo .txt UTF-8 com o texto')
    parser.add_argument('--voice',  default='faber')
    parser.add_argument('--output', default='output.wav')
    # Modo legado: argv posicional (mantido para compatibilidade)
    parser.add_argument('text_pos',  nargs='?', default=None)
    parser.add_argument('voice_pos', nargs='?', default=None)
    parser.add_argument('output_pos',nargs='?', default=None)

    args = parser.parse_args()

    # Prioridade: --file > posicional
    if args.file:
        with open(args.file, encoding='utf-8') as f:
            text = f.read().strip()
        voice  = args.voice
        output = args.output
    elif args.text_pos:
        # Modo legado — tenta decodificar corretamente
        try:
            text = args.text_pos.encode('latin-1').decode('utf-8')
        except Exception:
            text = args.text_pos
        voice  = args.voice_pos  or args.voice
        output = args.output_pos or args.output
    else:
        text   = "Olá."
        voice  = args.voice
        output = args.output

    text = normalize_ptbr(text)
    if not text:
        print("ERR:texto vazio", flush=True)
        return

    preset = VOICES.get(voice.lower())
    if not preset:
        preset = {"engine": "edge", "voice": voice, "pitch": "+0Hz", "rate": "-3%"}

    if preset["engine"] == "piper":
        wav_out = _piper(text, preset, output)
        print(f"OK:{wav_out}", flush=True)
    else:
        await _edge(text, preset, output)
        print(f"OK:{output}", flush=True)

asyncio.run(main())
