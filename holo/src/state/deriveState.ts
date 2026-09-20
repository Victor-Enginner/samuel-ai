/**
 * Máquina de estados do Samuel — parte PURA (sem React/Three/DOM), por isso testável com `node --test`.
 *
 * Por que "sinais" em vez de setar o estado direto?
 *  Vários eventos independentes competem (WS diz "pensando", o áudio diz "falando", o microfone diz "ouvindo").
 *  Se cada um escrevesse `mode = ...`, a ordem de chegada decidiria o estado (race). Com sinais booleanos
 *  o estado é uma FUNÇÃO dos sinais → determinístico, e não existe estado "preso" (cada sinal expira sozinho).
 */
export type SamuelMode = 'idle' | 'listening' | 'thinking' | 'speaking' | 'error';

export interface Signals {
  error: boolean;
  speaking: boolean; // áudio TTS enfileirado ou tocando (vem do audioEngine, não do WS)
  thinking: boolean; // LLM/pipeline processando
  listening: boolean; // microfone/STT ativo
}

export const NO_SIGNALS: Readonly<Signals> = Object.freeze({
  error: false,
  speaking: false,
  thinking: false,
  listening: false,
});

/** Prioridade: erro > falando > pensando > ouvindo > ocioso. */
export function deriveState(s: Signals): SamuelMode {
  if (s.error) return 'error';
  if (s.speaking) return 'speaking';
  if (s.thinking) return 'thinking';
  if (s.listening) return 'listening';
  return 'idle';
}
