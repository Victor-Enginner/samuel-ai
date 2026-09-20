/**
 * Expressões faciais do robô — parte PURA (testável com `node --test`).
 *
 * Duas camadas:
 *  1. base   : vem do ESTADO (idle→neutro, ouvindo, pensando, falando, erro)
 *  2. override: expressão pontual que expira sozinha (rindo, analisando, imaginando…) disparada por eventos
 * `error` sempre vence: uma falha nunca fica escondida atrás de um sorriso.
 */
import type { SamuelMode } from './deriveState.ts';

export type Expression =
  | 'neutral'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'happy'
  | 'laughing'
  | 'angry'
  | 'imagining'
  | 'analyzing'
  | 'error';

export const EXPRESSIONS: readonly Expression[] = [
  'neutral',
  'listening',
  'thinking',
  'speaking',
  'happy',
  'laughing',
  'angry',
  'imagining',
  'analyzing',
  'error',
];

const BASE: Record<SamuelMode, Expression> = {
  idle: 'neutral',
  listening: 'listening',
  thinking: 'thinking',
  speaking: 'speaking',
  error: 'error',
};

export function deriveExpression(mode: SamuelMode, override: Expression | null): Expression {
  if (mode === 'error') return 'error';
  return override ?? BASE[mode];
}
