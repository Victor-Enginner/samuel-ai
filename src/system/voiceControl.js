/**
 * Controle operacional de voz.
 * Mantem regras puras/testaveis fora do WebSocket.
 */

export function voiceForEvent(kind, fallback = null, env = process.env) {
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
      currentRun = { cancelled: false, startedAt: Date.now() };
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
        cancelled = true;
      }
      if (activeSpeech && !activeSpeech.cancelled) {
        activeSpeech.cancelled = true;
        cancelled = true;
      }
      if (cancelled) onCancel(reason);
      return cancelled;
    },
  };
}
