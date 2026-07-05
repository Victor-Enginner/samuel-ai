# Teste P4 — Endpointer do whisper_listen (sem microfone, RMS sintético)
import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src", "mic"))
from whisper_listen import Endpointer, CHUNK_DURATION, NO_SPEECH_TIMEOUT

fails = 0
def check(ok, desc):
    global fails
    print(("PASS" if ok else "FAIL") + " | " + desc)
    if not ok: fails += 1

def feed(ep, rms, n):
    """Alimenta n chunks com o mesmo rms; retorna o primeiro veredito não-None."""
    for i in range(n):
        v = ep.update(rms)
        if v: return v, i + 1
    return None, n

# ── 1. Fala + silêncio → para após silence_sec ───────────────────────────────
ep = Endpointer(0.012, silence_sec=1.4)
feed(ep, 0.001, 8)            # calibração (ambiente quieto)
feed(ep, 0.1, 20)             # 1.0s de fala
v, n = feed(ep, 0.001, 60)    # silêncio
check(v == "stop", f"endpoint após fala: stop em {n*CHUNK_DURATION:.2f}s de silêncio")
check(abs(n * CHUNK_DURATION - 1.4) < 0.11, f"silêncio respeitou ~1.4s (foi {n*CHUNK_DURATION:.2f}s)")

# ── 2. Nunca falou → no_speech rápido (não fica 60s preso) ───────────────────
ep = Endpointer(0.012, silence_sec=1.4)
v, n = feed(ep, 0.001, 500)
check(v == "no_speech", "sem fala → no_speech")
check(abs(n * CHUNK_DURATION - NO_SPEECH_TIMEOUT) < 0.11, f"timeout em ~{NO_SPEECH_TIMEOUT}s (foi {n*CHUNK_DURATION:.1f}s)")

# ── 3. Ambiente barulhento → calibração sobe o threshold ────────────────────
ep = Endpointer(0.012, silence_sec=1.4)
feed(ep, 0.02, 8)             # ruído ambiente alto durante calibração
check(ep.thr > 0.012, f"threshold subiu com ruído ({ep.thr:.3f})")
feed(ep, 0.03, 10)            # ruído contínuo abaixo do novo threshold
check(not ep.speech_started, "ruído não vira fala falsa")
feed(ep, 0.2, 5)              # fala de verdade (bem acima)
check(ep.speech_started, "fala real ainda é detectada")

# ── 4. Histerese: final de frase suave não corta a fala ─────────────────────
ep = Endpointer(0.012, silence_sec=1.4)
feed(ep, 0.001, 8)            # calibração quieta
feed(ep, 0.1, 14)             # 0.7s de fala forte
feed(ep, 0.009, 10)           # cauda suave: 0.009 > 0.6*0.012=0.0072 → ainda é fala
check(ep.silence_run == 0.0, "cauda suave (rms entre 0.6x e 1x thr) mantém a fala")

# ── 5. last_speech_sec permite aparar silêncio final ─────────────────────────
ep = Endpointer(0.012, silence_sec=1.4)
feed(ep, 0.001, 8)
feed(ep, 0.1, 20)
last_at_speech_end = ep.last_speech_sec
feed(ep, 0.001, 60)
check(ep.last_speech_sec == last_at_speech_end, "last_speech_sec congela quando a fala termina (base do trim)")

print("\n" + ("TODOS OS TESTES PASSARAM" if fails == 0 else f"{fails} FALHAS"))
sys.exit(0 if fails == 0 else 1)
