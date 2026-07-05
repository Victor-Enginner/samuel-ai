"""
Samuel AI — Wake Word Listener
Detecta a palavra "samuel" e envia sinal para o servidor via HTTP.
Usa openwakeword (Meta, MIT, < 1% CPU, 100% offline).

Uso: py wakeword.py [--port 5070]
"""
import sys, os, time, json, argparse
import urllib.request

def _load_env():
    here = os.path.dirname(os.path.abspath(__file__))
    for c in [os.path.join(here, "..", "..", ".env")]:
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

def notify_server(port: int):
    """Avisa o servidor Node que a wake word foi detectada."""
    try:
        req = urllib.request.Request(
            f"http://localhost:{port}/api/wakeword",
            data=json.dumps({"detected": True}).encode(),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        urllib.request.urlopen(req, timeout=2)
        print("[WakeWord] → Servidor notificado", flush=True)
    except Exception as e:
        print(f"[WakeWord] Erro ao notificar servidor: {e}", flush=True)

def run(port: int, threshold: float = 0.5):
    try:
        import numpy as np
        import sounddevice as sd
        from openwakeword.model import Model
    except ImportError as e:
        print(f"[WakeWord] ERRO: {e}")
        print("[WakeWord] Instale: pip install openwakeword sounddevice")
        sys.exit(1)

    print("[WakeWord] Carregando modelo...", flush=True)
    oww = Model(wakeword_models=["hey_jarvis"], inference_framework="onnx")
    print("[WakeWord] Ouvindo... (diga 'Samuel' para ativar)", flush=True)

    CHUNK  = 1280
    RATE   = 16000
    buffer = np.zeros(CHUNK, dtype=np.int16)
    cooldown = 0

    def audio_callback(indata, frames, t, status):
        nonlocal cooldown
        audio_data = indata[:, 0].astype(np.int16)
        prediction = oww.predict(audio_data)
        now = time.time()
        for _, score in prediction.items():
            if score >= threshold and now > cooldown:
                print(f"[WakeWord] Detectado! score={score:.2f}", flush=True)
                notify_server(port)
                cooldown = now + 3.0

    try:
        with sd.InputStream(samplerate=RATE, channels=1, dtype='int16',
                            blocksize=CHUNK, callback=audio_callback):
            print("[WakeWord] Stream ativo — pressione Ctrl+C para parar", flush=True)
            while True:
                time.sleep(0.1)
    except KeyboardInterrupt:
        print("[WakeWord] Encerrando...", flush=True)

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port",      type=int,   default=int(os.environ.get("PORT", 5070)))
    parser.add_argument("--threshold", type=float, default=0.5)
    args = parser.parse_args()
    run(args.port, args.threshold)
