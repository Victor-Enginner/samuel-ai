/**
 * SamuelState — store Zustand do Samuel.
 *
 * REGRA DE OURO: só entra aqui o que a UI React precisa RE-RENDERIZAR (estado, logs, texto, conexão).
 * Valores que mudam a 60 Hz (amplitude do áudio, uniforms de shader) NÃO ficam aqui: cada `set` do Zustand
 * notifica assinantes e re-renderiza componentes → 60 renders/s de React matam o FPS do WebGL.
 * Esses valores vivem em `visual` (hologram/visual.ts), um objeto mutável lido dentro do `useFrame`.
 */
import { create } from 'zustand';
import { deriveState, NO_SIGNALS } from './deriveState.ts';
import type { SamuelMode, Signals } from './deriveState.ts';
import type { LogLevel } from '../net/protocol.ts';
import type { Expression } from './deriveExpression.ts';

export type { SamuelMode } from './deriveState.ts';
export type Quality = 'high' | 'medium' | 'low';
export type Power = 'off' | 'booting' | 'online' | 'shutdown';
/** navegador = Web Speech (áudio vai ao Google) · whisper = local no servidor */
export type SttEngine = 'browser' | 'whisper';
/** robot = robô realista (PBR, rosto-tela de LEDs) · hologram = busto humano holográfico */
export type Look = 'robot' | 'hologram';

export interface LogEntry {
  id: number;
  t: number; // Date.now()
  level: LogLevel;
  text: string;
}

interface SamuelStore {
  mode: SamuelMode;
  signals: Signals;
  power: Power;
  quality: Quality;
  look: Look;
  stt: SttEngine;
  expression: Expression | null; // override pontual (expira sozinho)
  connected: boolean;
  demo: boolean; // sem backend: habilita o painel de simulação
  sessionId: string | null;
  logs: LogEntry[];
  transcript: string; // o que o usuário disse (parcial/final)
  reply: string; // resposta do Samuel em streaming
  tools: string[];
  metrics: { ttfaMs?: number; firstTokenMs?: number };

  setSignal: (key: keyof Signals, value: boolean, ttlMs?: number) => void;
  setPower: (p: Power) => void;
  setQuality: (q: Quality) => void;
  setLook: (l: Look) => void;
  setStt: (s: SttEngine) => void;
  setExpression: (e: Expression | null, ttlMs?: number) => void;
  setConnected: (c: boolean) => void;
  setDemo: (d: boolean) => void;
  setSession: (id: string) => void;
  log: (level: LogLevel, text: string) => void;
  setTranscript: (t: string) => void;
  appendReply: (t: string) => void;
  setReply: (t: string) => void;
  resetReply: () => void;
  addTools: (tools: string[]) => void;
  setMetrics: (m: { ttfaMs?: number; firstTokenMs?: number }) => void;
}

const MAX_LOGS = 60;
let logSeq = 0;
let exprTimer: ReturnType<typeof setTimeout> | undefined;
const initialLook = (): Look => {
  try {
    return new URLSearchParams(location.search).get('look') === 'hologram' ? 'hologram' : 'robot';
  } catch {
    return 'robot';
  }
};
// Um timer por sinal: renovar o TTL cancela o anterior (ex.: dois erros seguidos).
const ttlTimers: Partial<Record<keyof Signals, ReturnType<typeof setTimeout>>> = {};

export const useSamuelStore = create<SamuelStore>((set, get) => ({
  mode: 'idle',
  signals: { ...NO_SIGNALS },
  power: 'off',
  quality: 'high',
  look: initialLook(),
  stt: new URLSearchParams(location.search).get('stt') === 'whisper' ? 'whisper' : 'browser',
  expression: null,
  connected: false,
  demo: false,
  sessionId: null,
  logs: [],
  transcript: '',
  reply: '',
  tools: [],
  metrics: {},

  setSignal: (key, value, ttlMs) => {
    clearTimeout(ttlTimers[key]);
    delete ttlTimers[key];
    const signals = { ...get().signals, [key]: value };
    set({ signals, mode: deriveState(signals) });
    if (value && ttlMs) {
      // Sinais "sem evento de fim" (erro, wake word) expiram sozinhos → nunca fica preso num estado.
      ttlTimers[key] = setTimeout(() => get().setSignal(key, false), ttlMs);
    }
  },

  setPower: (power) => set({ power }),
  setQuality: (quality) => set({ quality }),
  setLook: (look) => set({ look }),
  setStt: (stt) => set({ stt }),
  setExpression: (expression, ttlMs) => {
    clearTimeout(exprTimer);
    set({ expression });
    // Expressão pontual sempre expira: o rosto volta ao que o ESTADO manda.
    if (expression && ttlMs) exprTimer = setTimeout(() => set({ expression: null }), ttlMs);
  },
  setConnected: (connected) => set({ connected }),
  setDemo: (demo) => set({ demo }),
  setSession: (sessionId) => set({ sessionId }),

  log: (level, text) =>
    set((s) => ({ logs: [...s.logs, { id: ++logSeq, t: Date.now(), level, text }].slice(-MAX_LOGS) })),

  setTranscript: (transcript) => set({ transcript }),
  appendReply: (t) => set((s) => ({ reply: (s.reply + t).slice(-8000) })),
  setReply: (t) => set({ reply: t.slice(-8000) }),
  resetReply: () => set({ reply: '' }),
  addTools: (tools) => set((s) => ({ tools: [...new Set([...tools, ...s.tools])].slice(0, 12) })),
  setMetrics: (m) => set((s) => ({ metrics: { ...s.metrics, ...m } })),
}));

/** Atalho para código fora do React (WS, áudio, driver). */
export const samuel = () => useSamuelStore.getState();
