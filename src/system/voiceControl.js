/**
 * Controle operacional de voz.
 * Mantem regras puras/testaveis fora do WebSocket.
 */

export function voiceForEvent(kind, fallback = null, env = process.env) {
  // Guard: cliente malformado (ex: voice:true) não pode virar "nome de voz"
  if (fallback && typeof fallback !== 'string') fallback = null;
  // Se o usuário selecionou explicitamente uma voz no chat/UI para o evento:
  if (fallback && (kind === 'normal' || !env[`TTS_VOICE_${String(kind).toUpperCase()}`])) {
    return String(fallback).toLowerCase();
  }
  const map = {
    alert: env.TTS_VOICE_ALERT,
    error: env.TTS_VOICE_ERROR,
    execution: env.TTS_VOICE_EXECUTION,
    normal: env.TTS_VOICE,
  };
  return (map[kind] || fallback || env.TTS_VOICE || 'faber').toLowerCase();
}

export function buildVoiceStatus({ wakeWordRunning = false, env = process.env } = {}) {
  return {
    wakeWord: {
      running: !!wakeWordRunning,
      enabledByEnv: env.WAKEWORD_ENABLED === 'true',
    },
    voices: {
      normal: voiceForEvent('normal', null, env),
      alert: voiceForEvent('alert', null, env),
      error: voiceForEvent('error', null, env),
      execution: voiceForEvent('execution', null, env),
    },
    bargeIn: true,
  };
}

export function createVoiceRunState({ onCancel = () => {} } = {}) {
  let currentRun = null;
  let activeSpeech = null;

  return {
    startRun() {
      const controller = new AbortController();
      currentRun = { cancelled: false, startedAt: Date.now(), controller, signal: controller.signal };
      return currentRun;
    },
    getCurrentRun() {
      return currentRun;
    },
    clearRun(run = currentRun) {
      if (!run || currentRun === run) currentRun = null;
    },
    setActiveSpeech(run) {
      activeSpeech = run || null;
    },
    clearActiveSpeech(run = activeSpeech) {
      if (!run || activeSpeech === run) activeSpeech = null;
    },
    isCancelled() {
      return !!currentRun?.cancelled;
    },
    cancel(reason = 'barge_in') {
      let cancelled = false;
      if (currentRun && !currentRun.cancelled) {
        currentRun.cancelled = true;
        if (!currentRun.signal?.aborted) currentRun.controller?.abort(reason);
        cancelled = true;
      }
      if (activeSpeech && !activeSpeech.cancelled) {
        activeSpeech.cancelled = true;
        if (!activeSpeech.signal?.aborted) activeSpeech.controller?.abort(reason);
        cancelled = true;
      }
      if (cancelled) onCancel(reason);
      return cancelled;
    },
  };
}
