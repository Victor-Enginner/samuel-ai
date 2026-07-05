/**
 * SAMUEL AI — SFX
 * Sons de interface SINTETIZADOS na hora (Web Audio API).
 * Sem arquivos de áudio, sem dependências, custo zero.
 *
 * Respeita localStorage 'sfxEnabled' (padrão: ligado).
 * Para mutar pelo console:  SFX.setEnabled(false)
 *
 * API:
 *   SFX.key()      — clique suave de tecla (com leve variação de tom)
 *   SFX.micOn()    — bip ascendente "microfone ativo"
 *   SFX.micOff()   — bip descendente "microfone desligado"
 *   SFX.confirm()  — acorde curto de confirmação (Enter pra enviar)
 */
(function () {
  'use strict';

  let ctx    = null;
  let master = null;

  function enabled() { return localStorage.getItem('sfxEnabled') !== 'false'; }

  // AudioContext é criado preguiçosamente (precisa de gesto do usuário — tecla/clique já contam)
  function ac() {
    if (!ctx) {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      master = ctx.createGain();
      master.gain.value = 0.9;
      master.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }

  /** Oscilador com envelope de ataque/decay curto */
  function tone(freq, t0, dur, { type = 'sine', gain = 0.08, glideTo = null } = {}) {
    const c   = ac();
    const osc = c.createOscillator();
    const g   = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (glideTo) osc.frequency.exponentialRampToValueAtTime(glideTo, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g).connect(master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  /** Estalo curto de ruído filtrado (a "textura" do clique mecânico) */
  function noiseTick(t0, dur, { freq = 2000, q = 0.7, gain = 0.05 } = {}) {
    const c = ac();
    const n = Math.max(1, Math.floor(c.sampleRate * dur));
    const buf = c.createBuffer(1, n, c.sampleRate);
    const d   = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n); // decai linear
    const src = c.createBufferSource(); src.buffer = buf;
    const bp  = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = freq; bp.Q.value = q;
    const g   = c.createGain(); g.gain.value = gain;
    src.connect(bp).connect(g).connect(master);
    src.start(t0); src.stop(t0 + dur);
  }

  const SFX = {
    /** clique de tecla — leve variação a cada toque pra soar natural */
    key() {
      if (!enabled()) return;
      try {
        const c = ac(); const t = c.currentTime;
        const v = 0.85 + Math.random() * 0.3;
        noiseTick(t, 0.028, { freq: 1850 + Math.random() * 550, q: 0.9, gain: 0.042 * v });
        tone(148 + Math.random() * 26, t, 0.05, { type: 'triangle', gain: 0.045 * v }); // "thock" grave
      } catch { /* silencioso */ }
    },
    /** microfone ativo — dois toques ascendentes */
    micOn() {
      if (!enabled()) return;
      try {
        const c = ac(); const t = c.currentTime;
        tone(660, t,        0.09, { type: 'sine', gain: 0.10 });
        tone(990, t + 0.07, 0.13, { type: 'sine', gain: 0.10 });
      } catch { /* silencioso */ }
    },
    /** microfone desligado — dois toques descendentes */
    micOff() {
      if (!enabled()) return;
      try {
        const c = ac(); const t = c.currentTime;
        tone(720, t,        0.09, { type: 'sine', gain: 0.08 });
        tone(470, t + 0.06, 0.13, { type: 'sine', gain: 0.08 });
      } catch { /* silencioso */ }
    },
    /** confirmação (Enter pra enviar) — pequeno arpejo ascendente */
    confirm() {
      if (!enabled()) return;
      try {
        const c = ac(); const t = c.currentTime;
        tone(1047, t,        0.10, { type: 'sine', gain: 0.10 }); // C6
        tone(1319, t + 0.08, 0.13, { type: 'sine', gain: 0.10 }); // E6
        tone(1568, t + 0.16, 0.18, { type: 'sine', gain: 0.08 }); // G6
      } catch { /* silencioso */ }
    },
    setEnabled(on) { localStorage.setItem('sfxEnabled', on ? 'true' : 'false'); },
    isEnabled: enabled,
  };

  window.SFX = SFX;
  console.log('[SFX] Pronto. (SFX.setEnabled(false) para mutar)');
})();
