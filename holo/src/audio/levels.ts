/**
 * audioBus — níveis de áudio SUAVIZADOS, mutáveis, lidos a 60 Hz pelo holograma.
 *
 * Suavização com ataque rápido / release lento (envelope follower), independente do FPS:
 *   cur += (alvo - cur) * (1 - exp(-dt / tau))
 * - Ataque curto (25 ms): o pulso "bate" junto com a sílaba, sem parecer atrasado.
 * - Release maior (120 ms): o brilho decai como um glow de verdade, sem tremer a cada amostra.
 * Um `lerp` fixo por frame (cur += (alvo-cur)*0.15) muda de comportamento em 30 vs 144 FPS; este não.
 */
import { audioEngine } from './audioEngine.ts';
import type { SamuelMode } from '../state/deriveState.ts';

export interface AudioBus {
  speak: number;
  mic: number;
  level: number; // fonte ativa do estado (listening → mic, demais → speak)
  bass: number;
  mid: number;
  treble: number;
}

export const audioBus: AudioBus = { speak: 0, mic: 0, level: 0, bass: 0, mid: 0, treble: 0 };

const follow = (cur: number, target: number, dt: number, tauUp: number, tauDown: number) =>
  cur + (target - cur) * (1 - Math.exp(-dt / (target > cur ? tauUp : tauDown)));

/** Amostra o motor de áudio e atualiza o barramento. Chamar UMA vez por frame. */
export function stepAudio(dt: number, mode: SamuelMode): void {
  const raw = audioEngine.sample();
  audioBus.speak = follow(audioBus.speak, raw.speak, dt, 0.025, 0.12);
  audioBus.mic = follow(audioBus.mic, raw.mic, dt, 0.04, 0.18);
  audioBus.bass = follow(audioBus.bass, raw.bass, dt, 0.03, 0.15);
  audioBus.mid = follow(audioBus.mid, raw.mid, dt, 0.03, 0.12);
  audioBus.treble = follow(audioBus.treble, raw.treble, dt, 0.02, 0.09);
  audioBus.level = mode === 'listening' ? audioBus.mic : audioBus.speak;
}
