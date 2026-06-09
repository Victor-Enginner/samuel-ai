"""
Calibrador de microfone do Samuel AI
Detecta nível de ruído, volume e qualidade do sinal

Uso: python calibrate.py [duração_segundos] [device_id]
Retorna JSON com resultado da calibração
"""

import sys
import json
import time
import numpy as np
import sounddevice as sd

# ─── Parâmetros ──────────────────────────────────────
SAMPLE_RATE = 16000
CHANNELS    = 1

def get_device(device_id=-1):
    """Retorna o ID do dispositivo válido."""
    if device_id >= 0:
        return device_id
    # Usa o padrão do sistema
    return sd.default.device[0]

def record_chunk(duration, device_id):
    """Grava um chunk de áudio e retorna o array numpy."""
    samples = int(SAMPLE_RATE * duration)
    audio   = sd.rec(samples, samplerate=SAMPLE_RATE, channels=CHANNELS,
                     dtype='float32', device=device_id)
    sd.wait()
    return audio.flatten()

def analyze(audio):
    """Analisa o áudio e retorna métricas."""
    rms    = float(np.sqrt(np.mean(audio ** 2)))
    peak   = float(np.max(np.abs(audio)))
    db_rms = 20 * np.log10(rms + 1e-9)

    # Detecta clipping
    clipping = float(np.mean(np.abs(audio) > 0.95))

    # Detecta silêncio
    silent = rms < 0.002

    # Qualidade do sinal
    if clipping > 0.01:
        quality = 'SATURADO'
        score   = 30
    elif rms > 0.05:
        quality = 'ÓTIMO'
        score   = 100
    elif rms > 0.015:
        quality = 'BOM'
        score   = 75
    elif rms > 0.005:
        quality = 'FRACO'
        score   = 40
    else:
        quality = 'SEM SINAL'
        score   = 0

    return {
        'rms':      round(rms, 5),
        'peak':     round(peak, 5),
        'db_rms':   round(db_rms, 1),
        'clipping': round(clipping, 4),
        'silent':   silent,
        'quality':  quality,
        'score':    score,
    }

def detect_events(audio, threshold_multiplier=4.0):
    """
    Detecta eventos sonoros (palmas, fala) no áudio.
    Retorna lista com timestamps dos eventos.
    """
    frame_size = int(SAMPLE_RATE * 0.05)  # janelas de 50ms
    frames     = [audio[i:i+frame_size] for i in range(0, len(audio) - frame_size, frame_size)]
    energies   = [float(np.sqrt(np.mean(f**2))) for f in frames]

    if not energies:
        return []

    # Linha de base = mediana dos frames mais silenciosos
    noise_floor  = float(np.percentile(energies, 30))
    threshold    = noise_floor * threshold_multiplier + 0.005

    events = []
    in_event = False
    event_start = 0

    for i, e in enumerate(energies):
        t = i * 0.05  # tempo em segundos
        if e > threshold and not in_event:
            in_event    = True
            event_start = t
        elif e <= threshold and in_event:
            in_event = False
            duration = t - event_start
            if duration > 0.05:  # ignora eventos muito curtos
                events.append({
                    'time':     round(event_start, 2),
                    'duration': round(duration, 2),
                    'energy':   round(max(energies[int(event_start/0.05):i]), 4),
                })

    return events

def calibrate(duration=3, device_id=-1):
    """Processo completo de calibração."""
    device = get_device(device_id)

    # Obtém info do dispositivo
    try:
        dev_info = sd.query_devices(device)
        dev_name = dev_info['name']
    except:
        dev_name = 'Desconhecido'

    phases = []

    # ── Fase 1: mede ruído de fundo (1 segundo em silêncio) ──
    phases.append({'phase': 'noise', 'status': 'recording'})
    noise_audio   = record_chunk(1.0, device)
    noise_metrics = analyze(noise_audio)

    # ── Fase 2: detecta eventos no áudio principal ──
    main_audio   = record_chunk(duration, device)
    main_metrics = analyze(main_audio)
    events       = detect_events(main_audio)

    # ── Diagnóstico ──
    issues      = []
    suggestions = []

    if main_metrics['score'] == 0:
        issues.append('Nenhum sinal detectado no microfone.')
        suggestions.append('Verifique se o microfone correto está selecionado no Windows.')
        suggestions.append('Abra: Configurações → Sistema → Som → Dispositivos de entrada.')

    elif main_metrics['quality'] == 'SATURADO':
        issues.append('Sinal saturado — volume do microfone muito alto.')
        suggestions.append('Reduza o volume de entrada do microfone para 60-80%.')

    elif main_metrics['quality'] == 'FRACO':
        issues.append('Sinal fraco — microfone longe ou volume baixo.')
        suggestions.append('Aumente o volume de entrada do microfone.')
        suggestions.append('Fique a 20-30cm do microfone ao falar.')

    if noise_metrics['rms'] > 0.02:
        issues.append('Ruído de fundo alto.')
        suggestions.append('Mova para um ambiente mais silencioso.')
        suggestions.append('Feche janelas e ventiladores próximos.')

    # ── Recomendação de sensibilidade para o navegador ──
    # Baseada no nível de ruído medido
    noise_rms = noise_metrics['rms']
    if noise_rms < 0.005:
        sensitivity = 'alta'      # ambiente quieto → pode ser mais sensível
    elif noise_rms < 0.015:
        sensitivity = 'media'
    else:
        sensitivity = 'baixa'     # muito ruído → precisa falar mais forte

    # Threshold de VAD (voice activity detection) recomendado
    vad_threshold = max(noise_rms * 5, 0.01)

    return {
        'ok':              main_metrics['score'] > 30,
        'device_id':       device,
        'device_name':     dev_name,
        'noise': {
            'rms':   noise_metrics['rms'],
            'db':    noise_metrics['db_rms'],
            'level': 'alto' if noise_metrics['rms'] > 0.02 else 'normal',
        },
        'signal':          main_metrics,
        'events_detected': len(events),
        'events':          events[:10],
        'sensitivity':     sensitivity,
        'vad_threshold':   round(vad_threshold, 5),
        'issues':          issues,
        'suggestions':     suggestions,
        'grade':           main_metrics['quality'],
        'score':           main_metrics['score'],
    }

if __name__ == '__main__':
    duration  = int(sys.argv[1]) if len(sys.argv) > 1 else 3
    device_id = int(sys.argv[2]) if len(sys.argv) > 2 else -1

    try:
        result = calibrate(duration, device_id)
        print(json.dumps(result, ensure_ascii=False))
    except Exception as e:
        print(json.dumps({'ok': False, 'error': str(e)}, ensure_ascii=False))
