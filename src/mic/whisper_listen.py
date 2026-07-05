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
SILENCE_DEFAULT   = 1.4         # seg de silêncio p/ encerrar (sobrescrito por argv 4)
MAX_DURATION      = 60          # gravação máxima em segundos
SPEECH_MIN        = 0.6         # mínimo de fala antes de aceitar silêncio
NO_SPEECH_TIMEOUT = 8.0         # seg sem fala alguma → desiste rápido (era 60s preso)
CALIBRATION_SEC   = 0.4         # mede o ruído ambiente no começo
MIC_GAIN          = 3.5         # amplificação do microfone (1.0 = sem ganho)


class Endpointer:
    """
    Decide quando a fala terminou, chunk a chunk (50ms).

    - Calibração: os primeiros CALIBRATION_SEC medem o ruído ambiente (percentil 25)
      e elevam o threshold se o ambiente for barulhento.
    - Histerese: começar a falar exige rms > threshold; CONTINUAR falando aceita
      rms > 0.6*threshold — finais de frase suaves não cortam a fala no meio.
    - Endpoint: após SPEECH_MIN de fala, silence_sec de silêncio encerra.
    - Sem fala: NO_SPEECH_TIMEOUT sem nenhuma fala → para de esperar.
    """

    def __init__(self, base_threshold, silence_sec=SILENCE_DEFAULT):
        self.base_thr     = base_threshold
        self.thr          = base_threshold
        self.silence_sec  = silence_sec
        self.speech_started = False
        self.speech_sec   = 0.0
        self.silence_run  = 0.0
        self.total_sec    = 0.0
        self.last_speech_sec = 0.0   # instante (em total_sec) do último chunk com fala
        self._cal_samples = []
        self._calibrated  = False

    def _calibrate(self, rms):
        self._cal_samples.append(rms)
        if len(self._cal_samples) * CHUNK_DURATION >= CALIBRATION_SEC:
            ordered = sorted(self._cal_samples)
            noise = ordered[len(ordered) // 4]            # percentil 25 — robusto se já falou
            self.thr = max(self.base_thr, min(noise * 3.0, 0.05))
            self._calibrated = True

    def update(self, rms):
        """Processa um chunk; retorna 'stop', 'no_speech' ou None (continua)."""
        self.total_sec += CHUNK_DURATION
        if not self._calibrated:
            # Janela de calibração: só mede o ambiente, não classifica fala —
            # senão o threshold base (ainda não ajustado) marca ruído como fala
            self._calibrate(rms)
            return None

        # Histerese: limiar mais baixo para CONTINUAR uma fala já iniciada
        threshold = self.thr if not self.speech_started else self.thr * 0.6
        is_speech = rms > threshold

        if is_speech:
            self.speech_started   = True
            self.speech_sec      += CHUNK_DURATION
            self.silence_run      = 0.0
            self.last_speech_sec  = self.total_sec
        else:
            self.silence_run += CHUNK_DURATION
            if self.speech_started and self.speech_sec >= SPEECH_MIN and self.silence_run >= self.silence_sec:
                return "stop"
            if not self.speech_started and self.total_sec >= NO_SPEECH_TIMEOUT:
                return "no_speech"

        if self.total_sec >= MAX_DURATION:
            return "stop"
        return None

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

def record_with_vad(device=-1, vad_threshold=0.012, silence_sec=SILENCE_DEFAULT):
    """
    Grava do microfone até o Endpointer detectar fim de fala.
    Retorna array numpy com o áudio (silêncio final já aparado).
    """
    import sounddevice as sd

    chunks = []
    ep     = Endpointer(vad_threshold, silence_sec)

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
        while True:
            chunk, _ = stream.read(CHUNK_SIZE)
            chunk    = chunk.flatten()
            # Amplifica o sinal antes do VAD — corrige microfone com volume baixo
            chunk    = np.clip(chunk * MIC_GAIN, -1.0, 1.0)
            rms      = float(np.sqrt(np.mean(chunk ** 2)))
            chunks.append(chunk.copy())

            verdict = ep.update(rms)
            if verdict == "no_speech":
                return np.array([], dtype=np.float32)
            if verdict == "stop":
                break

    if not chunks:
        return np.array([], dtype=np.float32)

    audio = np.concatenate(chunks)
    # Apara o silêncio final (mantém 0.4s após a última fala) — menos áudio
    # para o Whisper transcrever = resposta mais rápida
    keep_sec = ep.last_speech_sec + 0.4
    keep_samples = int(keep_sec * SAMPLE_RATE)
    if 0 < keep_samples < len(audio):
        audio = audio[:keep_samples]
    return audio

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
    silence_sec = float(sys.argv[4]) if len(sys.argv) > 4 else SILENCE_DEFAULT

    cache_dir = os.path.join(
        os.path.dirname(os.path.abspath(__file__)), "..", "..", "data", "models", "whisper"
    )
    os.makedirs(cache_dir, exist_ok=True)

    try:
        model = get_model(model_size, cache_dir)
        audio = record_with_vad(device, vad_thresh, silence_sec)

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
