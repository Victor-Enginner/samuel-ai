"""
STT local via faster-whisper + sounddevice
Grava do microfone com VAD automático e transcreve sem internet.

Instalar: pip install faster-whisper sounddevice numpy scipy

Modelos disponíveis (baixados automaticamente na primeira vez):
  tiny   — 39MB,  muito rápido, menos preciso
  base   — 74MB,  rápido, bom para comandos curtos
  small  — 244MB, equilíbrio ideal (padrão)
  medium — 769MB, mais preciso, mais lento

Fluxo com Node.js:
  Python imprime "LOADING_MODEL" durante download (primeira vez)
  Python imprime "LISTENING"    quando mic está ativo
  Python imprime JSON           com resultado ou erro
"""

import sys, os, json, tempfile, time
import numpy as np

SAMPLE_RATE       = 16000
CHANNELS          = 1
CHUNK_DURATION    = 0.05        # 50ms por chunk (para VAD responsivo)
CHUNK_SIZE        = int(SAMPLE_RATE * CHUNK_DURATION)
SILENCE_DURATION  = 2.5         # segundos de silêncio para parar (era 1.5 — muito curto)
MAX_DURATION      = 60          # gravação máxima em segundos
SPEECH_MIN        = 1.0         # mínimo de fala antes de aceitar silêncio (era 0.4)
MIC_GAIN          = 3.5         # amplificação do microfone (1.0 = sem ganho)

def get_model(model_size, cache_dir):
    from faster_whisper import WhisperModel
    print("LOADING_MODEL", flush=True)
    model = WhisperModel(
        model_size,
        device="cpu",
        compute_type="int8",
        download_root=cache_dir,
    )
    return model

def record_with_vad(device=-1, vad_threshold=0.012):
    """
    Grava do microfone até detectar silêncio prolongado.
    Retorna array numpy com o áudio completo.
    """
    import sounddevice as sd

    chunks         = []
    silence_sec    = 0.0
    speech_sec     = 0.0
    total_sec      = 0.0
    speech_started = False

    print("LISTENING", flush=True)

    stream_kwargs = dict(
        samplerate = SAMPLE_RATE,
        channels   = CHANNELS,
        dtype      = "float32",
        blocksize  = CHUNK_SIZE,
    )
    if device >= 0:
        stream_kwargs["device"] = device

    with sd.InputStream(**stream_kwargs) as stream:
        while total_sec < MAX_DURATION:
            chunk, _ = stream.read(CHUNK_SIZE)
            chunk    = chunk.flatten()
            # Amplifica o sinal antes do VAD — corrige microfone com volume baixo
            chunk    = np.clip(chunk * MIC_GAIN, -1.0, 1.0)
            rms      = float(np.sqrt(np.mean(chunk ** 2)))
            chunks.append(chunk.copy())
            total_sec += CHUNK_DURATION

            if rms > vad_threshold:
                speech_started = True
                speech_sec    += CHUNK_DURATION
                silence_sec    = 0.0
            else:
                silence_sec += CHUNK_DURATION
                if speech_started and speech_sec >= SPEECH_MIN and silence_sec >= SILENCE_DURATION:
                    break

    return np.concatenate(chunks) if chunks else np.array([], dtype=np.float32)

def save_wav(audio):
    """Salva array numpy como WAV 16-bit mono em arquivo temporário."""
    import scipy.io.wavfile as wav_io
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as f:
        path = f.name
    pcm = (np.clip(audio, -1.0, 1.0) * 32767).astype(np.int16)
    wav_io.write(path, SAMPLE_RATE, pcm)
    return path

def transcribe(model, wav_path):
    segments, _ = model.transcribe(
        wav_path,
        language    = "pt",
        beam_size   = 5,
        vad_filter  = True,
        vad_parameters = dict(
            min_silence_duration_ms = 1000,   # era 500 — aumentado para não cortar frases
            speech_pad_ms           = 400,    # era 200 — mais padding ao redor da fala
        ),
    )
    return " ".join(seg.text.strip() for seg in segments).strip()

# ─── Main ─────────────────────────────────────────────────────────────────────
if __name__ == "__main__":
    device      = int(sys.argv[1])   if len(sys.argv) > 1 else -1
    vad_thresh  = float(sys.argv[2]) if len(sys.argv) > 2 else 0.012
    model_size  = sys.argv[3]        if len(sys.argv) > 3 else "small"

    cache_dir = os.path.join(
        os.path.dirname(os.path.abspath(__file__)), "..", "..", "data", "models", "whisper"
    )
    os.makedirs(cache_dir, exist_ok=True)

    try:
        model = get_model(model_size, cache_dir)
        audio = record_with_vad(device, vad_thresh)

        # Áudio muito curto → nada foi dito
        if len(audio) < SAMPLE_RATE * 0.2:
            print(json.dumps({"success": False, "error": "Nenhuma fala detectada. Tente novamente."}))
            sys.exit(0)

        wav_path = save_wav(audio)
        try:
            text = transcribe(model, wav_path)
        finally:
            try: os.unlink(wav_path)
            except: pass

        if not text:
            print(json.dumps({"success": False, "error": "Não consegui entender. Tente falar mais perto do microfone."}))
        else:
            print(json.dumps({"success": True, "text": text}, ensure_ascii=False))

    except ImportError as e:
        print(json.dumps({
            "success": False,
            "error":   "faster-whisper não instalado.",
            "install": "pip install faster-whisper sounddevice numpy scipy",
            "detail":  str(e),
        }))
    except Exception as e:
        print(json.dumps({"success": False, "error": str(e)}))
