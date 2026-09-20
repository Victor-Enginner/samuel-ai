/**
 * Duplex Voice Session — Samuel AI
 * ================================
 * Sessão de voz FULL-DUPLEX: ouvir enquanto o Samuel fala, com barge-in por
 * voz real. Antes desta implementação, ouvir só era possível parando a fala
 * manualmente (clique) — sem detecção de turno e sem interrupção por voz.
 *
 * Arquitetura:
 *   MicStream (getUserMedia, persistente)
 *     ├─→ VAD (vad.js)          → speech_start / turn_end / barge_in
 *     └─→ SpeechRecognition     → transcript parcial/final (Chrome/Edge)
 *
 *   Fluxo do turno:
 *     speech_start → mostra "OUVINDO"
 *     turn_end     → envia transcript final ao server (type:'chat',
 *                    inputSource:'voice') — sem tecla Enter, sem botão.
 *
 *   Barge-in:
 *     VAD detecta fala sustentada durante fala do assistente (backchannels
 *     curtos "mhm"/"ahã" são filtrados pelo VAD) → interrompe áudio local
 *     (fila TTS) + envia {type:'barge_in'} ao server (cancela geração/TTS).
 *
 *   Backchannels intencionais ("mhm", "continua", "beleza") NÃO viram mensagem:
 *     se o transcript final do turno for só backchannel E o assistente estava
 *     falando, o turno é descartado silenciosamente.
 *
 * Uso:
 *   const duplex = SamuelDuplex.create({ ws, autoSendMs: 700 });
 *   await duplex.start();   // pede microfone + inicia VAD e reconhecimento
 *   duplex.stop();          // libera tudo
 *   duplex.enabled = false; // desliga sem liberar o mic (toggle rápido)
 */
(function () {
  'use strict';

  /** Emissor mínimo. */
  class _Emitter {
    constructor() { this._h = new Map(); }
    on(ev, fn) { if (!this._h.has(ev)) this._h.set(ev, new Set()); this._h.get(ev).add(fn); return this; }
    emit(ev, payload) {
      const set = this._h.get(ev);
      if (set) for (const fn of set) { try { fn(payload); } catch (e) { console.warn('[Duplex] handler:', e); } }
    }
  }

  // Turnos que são só reação — não devem disparar uma resposta nova.
  // Permite repetições separadas por espaço/pontuação ("hã hã", "ok, ok").
  const _BC_WORD = "h?[uoam]+m+h?|hm+|mhm|uhum+|uh[- ]?hum+|ah[áa]?|aham|aha|hã+|hmm?|t[áa]( bom)?|tá bom|ok|o?kay|certo|ent[ãa]o|beleza|blz|continua(r)?|sim|n[ãa]o|pode|vai|pr[oó]xim[oa]|mais|seguir|epa|ops|uhu|ihh?|putz|nossa";
  const BACKCHANNEL_RE = new RegExp(`^(${_BC_WORD})([\\s.,!?.]+(${_BC_WORD}))*[\\s.,!?.]*$`, 'i');

  const DEFAULTS = {
    /** Pausa (ms) para considerar fim de turno e enviar — menor = conversa fluida */
    turnEndMs: 700,
    /** Atraso extra (ms) após o fim de turno antes de enviar (dá tempo ao recognizer) */
    closeDelayMs: 350,
    /** Idioma do SpeechRecognition */
    lang: 'pt-BR',
    /** Filtro de backchannel ativo (não enviar "mhm" como mensagem) */
    filterBackchannel: true,
    /** Ganho do microfone (micSens das configurações) */
    micSens: 1.0,
  };

  class DuplexVoiceSession extends _Emitter {
    /**
     * @param {Object} opts
     * @param {WebSocket} opts.ws   WebSocket conectado ao server do Samuel
     * @param {Object} [opts]       demais opções (DEFAULTS)
     */
    constructor(opts = {}) {
      super();
      this.opts = { ...DEFAULTS, ...opts };
      this.ws = opts.ws || null;
      this.enabled = false;
      this.active = false;          // sessão duplex rodando (mic aberto)

      // Áudio
      this._micStream = null;
      this._vad = null;
      this._recognition = null;

      // Estado do turno
      this._finalText = '';         // transcrições finais acumuladas do turno
      this._interimText = '';       // transcrição parcial atual
      this._turnOpen = false;       // VAD disse que há fala em curso
      this._turnCloseTimer = null;
      this._assistantSpeaking = false;

      // Reconexão do recognizer (Chrome encerra sozinho periodicamente)
      this._restartTimer = null;
      this._stopping = false;

      // Métricas locais (exibidas no console de debug)
      this.stats = { turns: 0, bargeIns: 0, backchannelsDropped: 0, startedAt: 0 };
    }

    setWebSocket(ws) { this.ws = ws; }

    // ── Ciclo de vida ────────────────────────────────────────────────
    async start() {
      if (this.active) return true;
      const isSecure = window.isSecureContext || location.protocol === 'https:' ||
        ['localhost', '127.0.0.1'].includes(location.hostname);
      if (!isSecure) throw new Error('SEM_SECURE_CONTEXT');

      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SR) throw new Error('SEM_SPEECH_RECOGNITION');

      // 1. Microfone persistente (compartilhado por VAD e recognizer)
      this._micStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,   // essencial: evita o TTS voltar pelo mic
          noiseSuppression: true,
          autoGainControl: false,   // AGC do navegador atrapalha a calibração
        },
      });

      // 2. VAD
      const VADCtor = (window.SamuelVAD && window.SamuelVAD.VoiceActivityDetector) || null;
      if (!VADCtor) throw new Error('VAD não carregado (public/voice/vad.js)');
      this._vad = new VADCtor({
        micSens: this.opts.micSens,
        turnEndMs: this.opts.turnEndMs,
      });
      this._wireVAD();
      this._vad.start(this._micStream);

      // 3. Reconhecimento contínuo
      this._setupRecognition(SR);
      try { this._recognition.start(); } catch { /* já iniciado */ }

      this.active = true;
      this.enabled = true;
      this.stats.startedAt = Date.now();
      this.emit('started');
      return true;
    }

    stop() {
      this._stopping = true;
      this.enabled = false;
      clearTimeout(this._turnCloseTimer);
      clearTimeout(this._restartTimer);
      try { this._recognition?.stop(); } catch { /* ok */ }
      this._recognition = null;
      this._vad?.stop();
      this._vad = null;
      try { this._micStream?.getTracks().forEach(t => t.stop()); } catch { /* ok */ }
      this._micStream = null;
      this.active = false;
      this._resetTurn();
      this.emit('stopped');
      this._stopping = false;
    }

    /** Liga/desliga sem destruir a sessão (mantém mic aberto). */
    pause() { this.enabled = false; this.emit('state', 'paused'); }
    resume() { this.enabled = true; this.emit('state', 'listening'); }

    /** Atualiza ganho/limiar em runtime (slider de sensibilidade). */
    updateConfig(patch = {}) {
      Object.assign(this.opts, patch);
      this._vad?.updateConfig(patch);
    }

    /** Notificação de que o assistente está falando (habilita barge-in). */
    setAssistantSpeaking(active) {
      this._assistantSpeaking = !!active;
      this._vad?.setAssistantSpeaking(active);
    }

    get lastLevel() { return this._vad ? this._vad._lastRms || 0 : 0; }

    // ── VAD → eventos de turno ───────────────────────────────────────
    _wireVAD() {
      this._vad.on('speech_start', () => {
        if (!this.enabled) return;
        if (!this._turnOpen) {
          this._turnOpen = true;
          this._finalText = '';
          this._interimText = '';
        }
        clearTimeout(this._turnCloseTimer); // falou de novo → cancela envio pendente
        this.emit('state', 'listening');
      });

      // Fala contínua enquanto o timer de fechamento corre → cancela o envio
      // e mantém o turno aberto (evita enviar metade de uma frase)
      this._vad.on('level', (rms) => {
        if (this._turnOpen && this._turnCloseTimer && rms > this._vad.cfg.silenceThreshold * 2.5) {
          clearTimeout(this._turnCloseTimer);
          this._turnCloseTimer = null;
        }
      });      this._vad.on('turn_end', ({ forced } = {}) => {
        if (!this.enabled || !this._turnOpen) return;
        // Agenda o fechamento — dá tempo ao recognizer de emitir o resultado final
        clearTimeout(this._turnCloseTimer);
        this._turnCloseTimer = setTimeout(() => this._closeTurn(forced), this.opts.closeDelayMs);
      });

      this._vad.on('barge_in', () => {
        if (!this.enabled) return;
        this.stats.bargeIns++;
        this.emit('barge_in');
        // 1) corta a fala local imediatamente
        window.interruptSamuel?.('voice_barge_in');
        // 2) avisa o server para cancelar geração/TTS em andamento
        this._send({ type: 'barge_in', reason: 'voice_barge_in', sessionId: window.__samuelSessionId });
        this.emit('state', 'listening');
      });

      this._vad.on('level', (rms) => { this._vad._lastRms = rms; this.emit('level', rms); });
    }

    // ── SpeechRecognition → texto ────────────────────────────────────
    _setupRecognition(SR) {
      const rec = new SR();
      rec.lang = this.opts.lang;
      rec.continuous = true;        // não encerra na 1ª pausa — VAD manda no turno
      rec.interimResults = true;
      rec.maxAlternatives = 1;

      rec.onresult = (ev) => {
        if (!this.enabled) return;
        let interim = '';
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const r = ev.results[i];
          if (r.isFinal) this._finalText += r[0].transcript + ' ';
          else interim += r[0].transcript;
        }
        this._interimText = interim;
        const preview = (this._finalText + interim).trim();
        if (preview) this.emit('transcript', preview);
      };

      rec.onerror = (ev) => {
        // 'no-speech' e 'aborted' são normais em modo contínuo — ignora
        if (ev.error !== 'no-speech' && ev.error !== 'aborted') {
          console.warn('[Duplex] recognizer:', ev.error);
          this.emit('error', ev.error);
        }
      };

      rec.onend = () => {
        // Chrome encerra o recognizer sozinho; reinicia se a sessão segue ativa
        if (this.active && this.enabled && !this._stopping) {
          clearTimeout(this._restartTimer);
          this._restartTimer = setTimeout(() => {
            try { this._recognition?.start(); } catch { /* já rodando */ }
          }, 400);
        }
      };

      this._recognition = rec;
    }

    // ── Fechamento do turno → envio ──────────────────────────────────
    _closeTurn(forced) {
      const text = this._finalText.trim() || this._interimText.trim();
      this._resetTurn();

      if (!text) return;

      // Backchannel durante a fala do assistente: não interrompe com mensagem
      if (this.opts.filterBackchannel && this._assistantSpeaking &&
          BACKCHANNEL_RE.test(text)) {
        this.stats.backchannelsDropped++;
        console.log(`[Duplex] backchannel descartado: "${text}"`);
        this.emit('state', 'speaking'); // assistente continua de onde estava
        return;
      }

      this.stats.turns++;
      this.emit('turn', { text });
      this._send({
        type: 'chat',
        message: text,
        voice: window.__samuelVoice || 'faber',
        sessionId: window.__samuelSessionId,
        inputSource: 'voice',
      });
      this.emit('state', 'thinking');
    }

    _resetTurn() {
      this._turnOpen = false;
      this._finalText = '';
      this._interimText = '';
      clearTimeout(this._turnCloseTimer);
      this._turnCloseTimer = null;
    }

    _send(obj) {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify(obj));
      } else {
        console.warn('[Duplex] WS não aberto — mensagem descartada');
      }
    }
  }

  // ── Singleton + fábrica ──────────────────────────────────────────
  let _instance = null;

  function create(opts) {
    if (_instance) return _instance;
    _instance = new DuplexVoiceSession(opts);
    return _instance;
  }
  function get() { return _instance; }

  window.SamuelDuplex = { create, get, BACKCHANNEL_RE };
})();
