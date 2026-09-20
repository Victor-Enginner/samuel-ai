/**
 * audioEngine — TTS + microfone → AnalyserNode → níveis para o holograma.
 *
 * DECISÕES (o "porquê"):
 *
 * 1) TTS via AudioBufferSourceNode agendado, NÃO `new Audio(url)` por chunk (como o app atual faz).
 *    O servidor manda 1 WAV por frase. Com <audio> há um vão de dezenas de ms entre chunks (onended → novo Audio)
 *    e não dá para ligar um AnalyserNode com confiança em N elementos. Aqui cada chunk é decodificado e
 *    agendado em `nextStartTime` (relógio de áudio, preciso em amostras): fala sem emenda e UMA cadeia
 *    fonte → analyser → destination, então o que se mede é exatamente o que sai no alto-falante.
 *
 * 2) Sincronia áudio↔visual: o analyser lê o sinal no instante em que ele entra no grafo, mas o som só é ouvido
 *    `outputLatency` depois (buffer do driver de áudio; 20–100 ms no Windows). Sem compensar, o pulso do peito
 *    "adianta" a voz. Guardamos um histórico curto dos níveis e o visual lê o valor de `agora - latência`.
 *
 * 3) Microfone: analyser NÃO conectado ao destination (senão vira eco/feedback) e stream aberto só enquanto
 *    ouve (privacidade + o ícone de gravação do navegador some quando o Samuel não está ouvindo).
 *
 * 4) Auto-ganho: TTS e microfone têm volumes muito diferentes. Normalizamos pelo pico recente (com decaimento
 *    lento) para o pulso ocupar sempre a faixa 0..1, sem depender da voz escolhida nem do ganho do mic.
 */

export interface AudioLevels {
  speak: number; // 0..1  energia da voz do Samuel (já compensada de latência)
  mic: number; // 0..1  energia do microfone
  bass: number; // 0..1  60–250 Hz
  mid: number; // 0..1  250 Hz–2 kHz
  treble: number; // 0..1  2–8 kHz
}

interface Sample {
  t: number; // segundos (performance.now()/1000)
  speak: number;
  bass: number;
  mid: number;
  treble: number;
}

type SynthKind = 'speak' | 'mic';

const HISTORY_SECONDS = 0.6;
const FFT_SIZE = 1024;

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

class AudioEngine {
  private ctx: AudioContext | null = null;
  private speakerAnalyser: AnalyserNode | null = null;
  private micAnalyser: AnalyserNode | null = null;
  private micStream: MediaStream | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;

  private timeBuf = new Float32Array(FFT_SIZE) as Float32Array<ArrayBuffer>;
  private freqBuf = new Uint8Array(FFT_SIZE / 2) as Uint8Array<ArrayBuffer>;

  // fila de reprodução
  private chain: Promise<void> = Promise.resolve();
  private nextStart = 0;
  private active = new Set<AudioBufferSourceNode>();
  private pending = 0; // chunks enfileirados/decodificando/tocando
  private generation = 0; // invalida decodificações em voo após stop()
  private playing = false;
  private listeners = new Set<(playing: boolean) => void>();

  // auto-ganho
  private speakPeak = 0.08;
  private micPeak = 0.08;

  // histórico p/ compensar latência
  private history: Sample[] = [];

  // simulação (modo demo, sem backend)
  private synth: { kind: SynthKind; until: number } | null = null;

  /** Cria/retoma o AudioContext. DEVE ser chamado dentro de um gesto do usuário (política de autoplay). */
  ensure(): AudioContext {
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new Ctor({ latencyHint: 'interactive' });
      this.speakerAnalyser = this.ctx.createAnalyser();
      this.speakerAnalyser.fftSize = FFT_SIZE;
      this.speakerAnalyser.smoothingTimeConstant = 0.55;
      this.speakerAnalyser.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    return this.ctx;
  }

  /** Notifica quando "falando" liga/desliga (audioEngine é a fonte de verdade do sinal `speaking`). */
  onPlaybackChange(cb: (playing: boolean) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private setPlaying(v: boolean) {
    if (v === this.playing) return;
    this.playing = v;
    for (const cb of this.listeners) cb(v);
  }

  /** Enfileira 1 chunk (base64). A ordem de chegada é preservada mesmo que a decodificação demore. */
  enqueue(base64: string, _mime = 'audio/wav'): void {
    const ctx = this.ensure();
    const gen = this.generation;
    this.pending++;
    this.setPlaying(true); // liga ANTES de decodificar → sem "piscar" idle entre chunks

    this.chain = this.chain.then(async () => {
      try {
        if (gen !== this.generation) return;
        const bin = atob(base64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const buf = await ctx.decodeAudioData(bytes.buffer);
        if (gen !== this.generation) return;

        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.connect(this.speakerAnalyser!);
        const startAt = Math.max(ctx.currentTime + 0.03, this.nextStart);
        this.nextStart = startAt + buf.duration;
        this.active.add(src);
        src.onended = () => {
          this.active.delete(src);
          this.finishChunk(gen);
        };
        src.start(startAt);
      } catch (e) {
        console.warn('[audio] chunk inválido:', (e as Error).message);
        this.finishChunk(gen);
      }
    });
  }

  private finishChunk(gen: number) {
    if (gen !== this.generation) return;
    this.pending = Math.max(0, this.pending - 1);
    if (this.pending === 0) this.setPlaying(false);
  }

  /** Barge-in / cancelamento: corta tudo na hora. */
  stop(): void {
    this.generation++;
    for (const s of this.active) {
      s.onended = null;
      try {
        s.stop();
      } catch {
        /* já parado */
      }
    }
    this.active.clear();
    this.pending = 0;
    this.nextStart = 0;
    this.synth = null;
    this.setPlaying(false);
  }

  // ── microfone ─────────────────────────────────────────────────────────────
  async startMic(): Promise<void> {
    if (this.micStream) return;
    const ctx = this.ensure();
    this.micStream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: false },
    });
    this.micSource = ctx.createMediaStreamSource(this.micStream);
    this.micAnalyser = ctx.createAnalyser();
    this.micAnalyser.fftSize = FFT_SIZE;
    this.micAnalyser.smoothingTimeConstant = 0.4;
    this.micSource.connect(this.micAnalyser); // sem conectar ao destination: evita feedback
  }

  stopMic(): void {
    this.micSource?.disconnect();
    this.micAnalyser?.disconnect();
    this.micStream?.getTracks().forEach((t) => t.stop());
    this.micSource = this.micAnalyser = this.micStream = null;
    if (this.synth?.kind === 'mic') this.synth = null;
  }

  get micActive(): boolean {
    return !!this.micStream || this.synth?.kind === 'mic';
  }

  // ── demo ──────────────────────────────────────────────────────────────────
  /** Simula fala/escuta sem backend nem áudio real (modo demo / verificação visual). */
  simulate(kind: SynthKind, ms: number): void {
    this.synth = { kind, until: performance.now() + ms };
    if (kind === 'speak') {
      this.setPlaying(true);
      window.setTimeout(() => {
        if (this.synth && performance.now() >= this.synth.until - 20) {
          this.synth = null;
          if (this.pending === 0) this.setPlaying(false);
        }
      }, ms + 30);
    }
  }

  /** Envelope tipo fala: sílabas ~4 Hz × frase lenta × jitter. */
  private synthLevel(now: number): number {
    const t = now / 1000;
    const syl = Math.pow(0.5 + 0.5 * Math.sin(t * 2 * Math.PI * 4.3 + 1.7 * Math.sin(t * 0.9)), 1.6);
    const phrase = 0.62 + 0.38 * Math.sin(t * 2 * Math.PI * 0.7);
    const jitter = 0.85 + 0.15 * Math.sin(t * 37.0);
    return clamp01(syl * phrase * jitter * 1.05);
  }

  // ── amostragem por frame ──────────────────────────────────────────────────
  /** Chamar UMA vez por frame (o driver do holograma faz isso). Retorna níveis já compensados de latência. */
  sample(): AudioLevels {
    const now = performance.now();
    const nowS = now / 1000;
    const synthOn = !!this.synth && now < this.synth.until;

    let rawSpeak = 0;
    let bass = 0;
    let mid = 0;
    let treble = 0;
    let mic = 0;

    if (this.speakerAnalyser && this.playing && !(synthOn && this.synth!.kind === 'speak')) {
      this.speakerAnalyser.getFloatTimeDomainData(this.timeBuf);
      rawSpeak = this.normalize(this.rms(this.timeBuf), 'speak');
      this.speakerAnalyser.getByteFrequencyData(this.freqBuf);
      const bin = (this.ctx?.sampleRate ?? 48000) / FFT_SIZE;
      bass = this.band(60, 250, bin) * 1.5;
      mid = this.band(250, 2000, bin) * 1.6;
      treble = this.band(2000, 8000, bin) * 2.4;
    } else if (synthOn && this.synth!.kind === 'speak') {
      rawSpeak = this.synthLevel(now);
      bass = rawSpeak * 0.9;
      mid = rawSpeak * (0.6 + 0.3 * Math.sin(nowS * 9));
      treble = rawSpeak * (0.4 + 0.4 * Math.sin(nowS * 23));
    }

    if (this.micAnalyser) {
      this.micAnalyser.getFloatTimeDomainData(this.timeBuf);
      mic = this.normalize(this.rms(this.timeBuf), 'mic');
    } else if (synthOn && this.synth!.kind === 'mic') {
      mic = this.synthLevel(now * 0.85);
    }

    // histórico → leitura atrasada pela latência de saída
    this.history.push({ t: nowS, speak: rawSpeak, bass, mid, treble });
    const cutoff = nowS - HISTORY_SECONDS;
    while (this.history.length > 2 && this.history[0].t < cutoff) this.history.shift();

    const latency = this.ctx ? Math.min(0.25, (this.ctx.outputLatency || 0) + (this.ctx.baseLatency || 0)) : 0;
    const target = nowS - latency;
    let s = this.history[0];
    for (let i = this.history.length - 1; i >= 0; i--) {
      if (this.history[i].t <= target) {
        s = this.history[i];
        break;
      }
    }

    return {
      speak: clamp01(s.speak),
      mic: clamp01(mic),
      bass: clamp01(s.bass),
      mid: clamp01(s.mid),
      treble: clamp01(s.treble),
    };
  }

  private rms(buf: Float32Array): number {
    let sum = 0;
    for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
    return Math.sqrt(sum / buf.length);
  }

  /** RMS → 0..1 com auto-ganho por pico (decai devagar) e curva de compressão perceptual. */
  private normalize(rms: number, which: 'speak' | 'mic'): number {
    const key = which === 'speak' ? 'speakPeak' : 'micPeak';
    this[key] = Math.max(this[key] * 0.9993, rms, 0.03); // piso: não amplifica ruído de fundo
    const gate = which === 'mic' ? 0.008 : 0;
    return Math.pow(clamp01((rms - gate) / this[key]), 0.75);
  }

  private band(lo: number, hi: number, binHz: number): number {
    const a = Math.max(1, Math.floor(lo / binHz));
    const b = Math.min(this.freqBuf.length - 1, Math.ceil(hi / binHz));
    let sum = 0;
    for (let i = a; i <= b; i++) sum += this.freqBuf[i];
    return sum / (b - a + 1) / 255;
  }

  /** Para o waveform do HUD (barras) — lê a fonte ativa sem alocar. */
  getWaveform(out: Uint8Array<ArrayBuffer>, source: 'speak' | 'mic'): boolean {
    const an = source === 'mic' ? this.micAnalyser : this.speakerAnalyser;
    if (!an) return false;
    an.getByteFrequencyData(out);
    return true;
  }
}

export const audioEngine = new AudioEngine();
