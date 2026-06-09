"""
Samuel AI — TTS Engine
3 vozes curadas para PT-BR:
  jarvis  → edge-tts AntonioNeural      (online,  rápido, tom autoritário)
  thalita → edge-tts ThalitaMultilingual (online,  rápido, ultra natural)
  samuel  → Coqui XTTS v2               (offline, humano, suporta voice cloning)

Voice cloning para 'samuel':
  Coloque um arquivo WAV de 6-30s em:
    data/voice_ref/samuel_ref.wav
  O XTTS adotará automaticamente essa voz.

pip install edge-tts TTS
"""
import sys, os, asyncio

# ─── As 3 vozes ───────────────────────────────────────────────────────────────

VOICES = {
    "jarvis": {
        "engine": "edge",
        "voice":  "pt-BR-AntonioNeural",
        "pitch":  "-4Hz",
        "rate":   "-8%",
        # Tom: autoritário e técnico sem soar robótico.
        # AntonioNeural tem boa pronúncia de termos técnicos em PT-BR.
    },
    "thalita": {
        "engine": "edge",
        "voice":  "pt-BR-ThalitaMultilingualNeural",
        "pitch":  "+1Hz",
        "rate":   "-4%",
        # Tom: natural, moderno, expressivo.
        # ThalitaMultilingual é a voz PT-BR mais avançada da Microsoft.
    },
    "samuel": {
        "engine":  "xtts",
        "speaker": "Gilberto Mathias",
        # Tom: humano real, off-line, suporta voice cloning.
        # Para clonar: adicione data/voice_ref/samuel_ref.wav
    },
    "nativo": {
        "engine": "pyttsx3",
        "rate": 170,
        # Tom: voz offline local do Windows (leve e rápida)
    },
}

# Caminho para arquivo de referência de voz clonada
_HERE     = os.path.dirname(os.path.abspath(__file__))
_ROOT     = os.path.join(_HERE, "..", "..")
CLONE_REF = os.path.join(_ROOT, "data", "voice_ref", "samuel_ref.wav")

# ─── engine: edge-tts ─────────────────────────────────────────────────────────

async def _edge(text, preset, output):
    import edge_tts
    kwargs = {"voice": preset["voice"]}
    if preset.get("pitch"): kwargs["pitch"] = preset["pitch"]
    if preset.get("rate"):  kwargs["rate"]  = preset["rate"]
    await edge_tts.Communicate(text, **kwargs).save(output)

# ─── engine: XTTS v2 ──────────────────────────────────────────────────────────

def _xtts(text, preset, output):
    import subprocess
    script  = os.path.join(_HERE, "tts_xtts.py")
    speaker = preset.get("speaker", "Gilberto Mathias")
    # Usa voice cloning se existir arquivo de referência
    ref     = CLONE_REF if os.path.exists(CLONE_REF) else ""
    result  = subprocess.run(
        [sys.executable, script, text, speaker, output, ref],
        capture_output=True, text=True, timeout=120,
    )
    if result.returncode != 0:
        raise RuntimeError(result.stderr.strip() or "XTTS falhou sem mensagem de erro")

# ─── engine: pyttsx3 (SAPI5 Nativo) ───────────────────────────────────────────

def _pyttsx3(text, preset, output):
    import pyttsx3
    engine = pyttsx3.init()
    if preset.get("rate"):
        engine.setProperty("rate", preset["rate"])
    engine.save_to_file(text, output)
    engine.runAndWait()

# ─── Main ─────────────────────────────────────────────────────────────────────

async def main():
    text   = sys.argv[1] if len(sys.argv) > 1 else "Olá."
    voice  = sys.argv[2] if len(sys.argv) > 2 else "jarvis"
    output = sys.argv[3] if len(sys.argv) > 3 else "output.mp3"

    preset = VOICES.get(voice.lower())
    if not preset:
        # Fallback: aceita qualquer ID de voz edge-tts diretamente
        preset = {"engine": "edge", "voice": voice, "pitch": "+0Hz", "rate": "-3%"}

    if preset["engine"] == "xtts":
        wav_out = output.rsplit(".", 1)[0] + ".wav"
        _xtts(text, preset, wav_out)
        print(f"OK:{wav_out}", flush=True)
    elif preset["engine"] == "pyttsx3":
        wav_out = output.rsplit(".", 1)[0] + ".wav"
        _pyttsx3(text, preset, wav_out)
        print(f"OK:{wav_out}", flush=True)
    else:
        await _edge(text, preset, output)
        print(f"OK:{output}", flush=True)

asyncio.run(main())
