/**
 * VAD + Turn Detection client-side — Samuel AI
 * =============================================
 * O que este módulo resolve (não existia no projeto):
 *   - Detecção de INÍCIO de fala por energia RMS real do microfone
 *     (antes: só timers de silêncio após resultados do SpeechRecognition).
 *   - Detecção de FIM DE TURNO (pausa sustentada) → evento único `turn_end`.
 *   - Barge-in durante a fala do assistente: fala alta sustentada do usuário
 *     interrompe; sons curtos ("mhm", "ahã", tosse) são ignorados (backchannel).
 *
 * Design técnico:
 *   - Energia RMS em janelas de ~32ms (fftSize 1024), agregada em blocos de
 *     ~64ms no rAF para suavizar sem custo de CPU relevante.
 *   - Dois limiares com histerese: entra em fala acima de `speechThreshold`,
 *     só sai abaixo de `silenceThreshold` (evita flicker no meio da palavra).
 *   - Limiar de fala auto-calibrado: sobe para p95 do ruído ambiente + margem
 *     após `calibrationMs` de silêncio no início da sessão.
 *   - Ganho do microfone (micSens das configurações) multiplica o RMS antes
 *     da comparação — mesma sensibilidade usada pelo orb.
 *
 * Uso:
 *   const vad = new SamuelVAD.VoiceActivityDetector({ micSens: 1.0 });
 *   await vad.start(stream);           // stream = getUserMedia({ audio: true })
 *   vad.on('speech_start', fn);  vad.on('turn_end', fn);  vad.on('barge_in', fn);
 *   vad.on('level', (rms) => {});      // por bloco, p/ visualização
 *   vad.updateConfig({ micSens: 1.5 });
 *   vad.stop();
 */
(function () {
  'use strict';

  /** Emissor mínimo (sem dependências). */
  class _Emitter {
    constructor() { this._h = new Map(); }
    on(ev, fn) { if (!this._h.has(ev)) this._h.set(ev, new Set()); this._h.get(ev).add(fn); return this; }
    off(ev, fn) { const s = this._h.get(ev); if (s) s.delete(fn); return this; }
    emit(ev, payload) {
      const set = this._h.get(ev);
      if (set) for (const fn of set) { try { fn(payload); } catch (e) { console.warn('[VAD] handler:', e); } }
    }
  }

  const DEFAULTS = {
    silenceThreshold: 0.012,   // RMS mínimo para contar como silêncio (histerese inferior)
    speechThreshold: 0.045,    // RMS inicial para considerar fala (pré-calibração)
    turnEndMs: 700,            // pausa sustentada para declarar fim de turno
    bargeInMs: 220,            // fala sustentada durante fala do assistente → barge-in
    noiseMargin: 2.2,          // margem acima do ruído p95 ao auto-calibrar
    calibrationMs: 900,        // janela de calibração de ruído no início
    maxUtteranceMs: 60000,     // fala interminável → força fim de turno (rede/eco)
    micSens: 1.0,              // ganho aplicado ao RMS (slider de sensibilidade)
    minSpeechMs: 250,          // duração mínima de fala p/ emitir eventos
  };

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  class VoiceActivityDetector extends _Emitter {
    constructor(config = {}) {
      super();
      this.cfg = { ...DEFAULTS, ...config };
      this.listening = false;

      // Áudio
      this._ctx = null;
      this._analyser = null;
      this._source = null;
      this._buf = null;

      // Estado do detector
      this._speaking = false;
      this._speechStartedAt = 0;
      this._lastLoudAt = 0;
      this._bargeStartAt = 0;
      this._lastEmit = { speechStart: 0, turnEnd: 0, bargeIn: 0 };
      this._inAssistantSpeech = false;

      // Calibração de ruído
      this._noiseSamples = [];
      this._calibrating = false;
      this._calibratedThreshold = null;

      this._lastFrameAt = 0;
    }

    /** Define que o assistente está falando — habilita detecção de barge-in. */
    setAssistantSpeaking(active) {
      this._inAssistantSpeech = !!active;
      if (active) this._bargeStartAt = 0; // recomeça a janela de sustentação
    }

    /** Atualiza limiares em runtime (ex.: slider de sensibilidade). */
    updateConfig(patch = {}) {
      if (patch.micSens !== undefined && patch.micSens > 0) this.cfg.micSens = patch.micSens;
      if (patch.speechThreshold !== undefined) {
        this.cfg.speechThreshold = clamp(patch.speechThreshold, 0.004, 0.5);
        this._calibratedThreshold = null; // threshold manual vence a calibração
      }
      if (patch.silenceThreshold !== undefined) this.cfg.silenceThreshold = clamp(patch.silenceThreshold, 0.002, 0.4);
      if (patch.turnEndMs !== undefined) this.cfg.turnEndMs = clamp(patch.turnEndMs, 250, 5000);
    }

    /**
     * Inicia a análise sobre um MediaStream já obtido pelo chamador
     * (o chamador controla o ciclo de vida das tracks).
     */
    start(stream) {
      if (this.listening) return;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) throw new Error('Web Audio API indisponível neste navegador.');

      this._ctx = new AC();
      this._source = this._ctx.createMediaStreamSource(stream);
      this._analyser = this._ctx.createAnalyser();
      this._analyser.fftSize = 1024;                 // janela ~21ms @ 48kHz
      this._analyser.smoothingTimeConstant = 0.5;
      this._buf = new Float32Array(this._analyser.fftSize);
      // NÃO conecta ao destination — análise sem loopback nos alto-falantes.
      this._source.connect(this._analyser);

      this.listening = true;
      this._speaking = false;
      this._noiseSamples = [];
      this._calibrating = true;
      this._calibratedThreshold = null;
      this._calibrationEndsAt = performance.now() + this.cfg.calibrationMs;
      this._lastFrameAt = performance.now();
      this._loop();
    }

    stop() {
      this.listening = false;
      try { this._source?.disconnect(); } catch { /* ok */ }
      this._source = null;
      this._analyser = null;
      this._buf = null;
      if (this._ctx && this._ctx.state !== 'closed') {
        const ctx = this._ctx;
        ctx.close().catch(() => {});
      }
      this._ctx = null;
      this._speaking = false;
    }

    get isSpeaking() { return this._speaking; }

    // ── Loop principal ────────────────────────────────────────────────
    _loop = () => {
      if (!this.listening || !this._analyser) return;
      requestAnimationFrame(this._loop);

      const now = performance.now();
      const dt = now - this._lastFrameAt;
      if (dt < 48) return; // agrega em blocos de ~64ms efetivos
      this._lastFrameAt = now;

      // RMS das amostras de tempo — mais fiel à fala que energia por frequência
      this._analyser.getFloatTimeDomainData(this._buf);
      let sum = 0;
      for (let i = 0; i < this._buf.length; i++) sum += this._buf[i] * this._buf[i];
      const rawRms = Math.sqrt(sum / this._buf.length);
      const rms = rawRms * this.cfg.micSens;

      // 1) Calibração: primeiros ~900ms assumem silêncio ambiente
      if (this._calibrating) {
        this._noiseSamples.push(rawRms);
        if (now >= this._calibrationEndsAt) {
          this._calibrating = false;
          const sorted = this._noiseSamples.slice().sort((a, b) => a - b);
          const p95 = sorted[Math.floor(sorted.length * 0.95)] || 0;
          const auto = p95 * this.cfg.noiseMargin + 0.008;
          this._calibratedThreshold = clamp(auto, this.cfg.silenceThreshold * 1.4, this.cfg.speechThreshold);
          console.log(`[VAD] Calibrado: ruído p95=${p95.toFixed(4)} → threshold=${this._calibratedThreshold.toFixed(4)}`);
        }
        return; // não emite eventos durante a calibração
      }

      const speechTh = this._calibratedThreshold ?? this.cfg.speechThreshold;
      const silenceTh = this.cfg.silenceThreshold;

      this.emit('level', rms);

      // 2) Histerese: entra em fala acima de speechTh; sai por silêncio sustentado
      if (!this._speaking && rms > speechTh) {
        this._speaking = true;
        this._speechStartedAt = now;
        this._lastLoudAt = now;
      } else if (this._speaking && rms > silenceTh) {
        this._lastLoudAt = now;
      }

      const speechDuration = now - this._speechStartedAt;
      const silenceDuration = now - this._lastLoudAt;

      // 3) speech_start (com duração mínima para ignorar cliques/estalos)
      if (this._speaking && speechDuration >= this.cfg.minSpeechMs &&
          now - this._lastEmit.speechStart > 800) {
        this._lastEmit.speechStart = now;
        this.emit('speech_start', { rms, durationMs: speechDuration });
      }

      // 4) turn_end: fala durou o mínimo e o silêncio passou de turnEndMs
      if (this._speaking && speechDuration >= this.cfg.minSpeechMs &&
          silenceDuration >= this.cfg.turnEndMs) {
        this._speaking = false;
        if (now - this._lastEmit.turnEnd > 400) {
          this._lastEmit.turnEnd = now;
          this.emit('turn_end', { durationMs: speechDuration, endedAt: Date.now() });
        }
      }

      // 5) Segurança: fala interminável → força fim de turno
      if (this._speaking && speechDuration > this.cfg.maxUtteranceMs) {
        this._speaking = false;
        this.emit('turn_end', { durationMs: speechDuration, forced: true, endedAt: Date.now() });
      }

      // 6) Barge-in: usuário falando DURANTE a fala do assistente.
      //    Requer sustentação (bargeInMs) — "mhm"/"ahã" curtos não contam.
      if (this._inAssistantSpeech && rms > speechTh * 1.15) {
        if (!this._bargeStartAt) this._bargeStartAt = now;
        if (now - this._bargeStartAt >= this.cfg.bargeInMs &&
            now - this._lastEmit.bargeIn > 1200) {
          this._lastEmit.bargeIn = now;
          this._bargeStartAt = 0;
          this._speaking = true;                    // o turno do usuário já começou
          this._speechStartedAt = now - this.cfg.bargeInMs;
          this._lastLoudAt = now;
          this.emit('barge_in', { rms });
          this.emit('speech_start', { rms, bargeIn: true });
        }
      } else if (this._inAssistantSpeech) {
        this._bargeStartAt = 0;
      }
    };
  }

  // ── Singleton de conveniência ──────────────────────────────────────
  let _singleton = null;
  function getVAD(config) {
    if (!_singleton) _singleton = new VoiceActivityDetector(config);
    return _singleton;
  }

  window.SamuelVAD = { VoiceActivityDetector, getVAD };
})();
