/**
 * expressions — "personalidade" do rosto-tela de LEDs. Uma linha por expressão (FACE_TARGETS);
 * stepFace() interpola (amortecimento exponencial) do que está na tela para o alvo, então TODA troca
 * de expressão é um morph suave: olho redondo → arco → fenda, boca linha → sorriso → equalizador.
 *
 * Unidades: metros "de tela" (a área de LEDs tem ~0.74 × 0.54). Olhos em (±eyeSep, +0.13), boca em (0, −0.17).
 *  eyeR      0 = retângulo, 1 = pílula/círculo
 *  eyeTilt   >0 = ZANGADO (canto interno desce) · <0 = triste
 *  eyeArc    >0 = feliz "^ ^" (crescente) · <0 = "∪ ∪"
 *  mouthCurve>0 = sorriso · <0 = tristeza/careta
 *  bars      0..1 mistura "boca-forma" ↔ EQUALIZADOR de barras (lip-sync por espectro do áudio)
 */
import { Color } from 'three';
import type { Expression } from '../state/deriveExpression.ts';
import type { SamuelMode } from '../state/deriveState.ts';
import { audioBus } from '../audio/levels.ts';
import { audioEngine } from '../audio/audioEngine.ts';
import { visual } from '../hologram/visual.ts';

export interface FaceNumbers {
  eyeW: number;
  eyeH: number;
  eyeR: number;
  eyeTilt: number;
  eyeArc: number;
  eyeSep: number;
  gazeX: number;
  gazeY: number;
  mouthW: number;
  mouthOpen: number;
  mouthCurve: number;
  mouthTh: number;
  mouthFlat: number;
  bars: number;
  dots: number;
  scan: number;
  sparkle: number;
  reticle: number;
  rainbow: number;
  shake: number;
  strobe: number;
  gain: number;
}

export interface FaceTarget extends FaceNumbers {
  color: string;
  lambda: number;
}

const base: FaceNumbers = {
  eyeW: 0.085, eyeH: 0.07, eyeR: 0.6, eyeTilt: 0, eyeArc: 0, eyeSep: 0.2, gazeX: 0, gazeY: 0,
  mouthW: 0.1, mouthOpen: 0, mouthCurve: 0.25, mouthTh: 0.013, mouthFlat: 0,
  bars: 0, dots: 0, scan: 0, sparkle: 0, reticle: 0, rainbow: 0, shake: 0, strobe: 0, gain: 1,
};
const T = (color: string, lambda: number, o: Partial<FaceNumbers>): FaceTarget => ({ ...base, ...o, color, lambda });

export const FACE_TARGETS: Record<Expression, FaceTarget> = {
  neutral: T('#ff2a3d', 7, {}),
  // Atento: olhos maiores e redondos + microfone vira barras pequenas na boca.
  listening: T('#ff5a7e', 9, { eyeW: 0.09, eyeH: 0.098, eyeR: 1, mouthW: 0.06, mouthCurve: 0, bars: 0.55, gain: 1.15 }),
  // Pensando: olhar para cima/lado (o wander do visual adiciona a varredura), cor ciano, "· · ·" na boca.
  thinking: T('#19e6ff', 8, { eyeH: 0.055, eyeR: 0.8, gazeX: -0.6, gazeY: 0.7, mouthCurve: 0, dots: 1, mouthTh: 0.0 }),
  // Falando: boca = equalizador de LEDs seguindo o espectro do TTS (o "lip-sync").
  speaking: T('#ff4a2a', 9, { eyeH: 0.075, mouthW: 0.14, mouthCurve: 0, bars: 1, gain: 1.2 }),
  happy: T('#ffb02e', 8, { eyeW: 0.09, eyeH: 0.08, eyeArc: 1, mouthW: 0.13, mouthCurve: 1, mouthTh: 0.015 }),
  laughing: T('#ffb02e', 10, { eyeW: 0.09, eyeH: 0.075, eyeArc: 1, mouthW: 0.15, mouthOpen: 0.06, mouthCurve: 0.9, mouthFlat: 1, shake: 1, gain: 1.25 }),
  angry: T('#ff0a1a', 12, { eyeW: 0.1, eyeH: 0.05, eyeR: 0.15, eyeTilt: 0.5, mouthW: 0.11, mouthCurve: -0.55, mouthTh: 0.017, shake: 0.25, gain: 1.3 }),
  imagining: T('#c78bff', 8, { eyeW: 0.09, eyeH: 0.092, eyeR: 1, gazeX: 0.3, gazeY: 0.75, mouthW: 0.05, mouthOpen: 0.022, mouthCurve: 0.2, sparkle: 1, rainbow: 1, gain: 1.15 }),
  analyzing: T('#7df3ff', 9, { eyeW: 0.1, eyeH: 0.03, eyeR: 0.5, mouthW: 0.12, mouthCurve: 0, mouthTh: 0.009, scan: 1, reticle: 1 }),
  error: T('#ff0a1a', 16, { eyeW: 0.1, eyeH: 0.045, eyeR: 0.2, eyeTilt: 0.45, mouthW: 0.14, mouthCurve: 0, bars: 0.8, shake: 1, strobe: 1, gain: 1.4 }),
};

const { color: _c, lambda: _l, ...baseNumeric } = FACE_TARGETS.neutral;

export const face = {
  expr: 'neutral' as Expression,
  p: { ...baseNumeric } as FaceNumbers,
  color: new Color(FACE_TARGETS.neutral.color),
  bars: new Float32Array(16),
  blinkOpen: 1,
  shakeY: 0,
  strobe: 1,
};

const _target = new Color();
const spec = new Uint8Array(512) as Uint8Array<ArrayBuffer>;
const damp = (cur: number, target: number, lambda: number, dt: number) => cur + (target - cur) * (1 - Math.exp(-lambda * dt));

/** 16 barras log-espaçadas (≈95 Hz–3,8 kHz: faixa da voz) a partir do analyser; sintético quando não há espectro. */
function stepBars(dt: number, mode: SamuelMode, expr: Expression): void {
  const t = visual.time;
  const level = expr === 'error' ? 0.65 : audioBus.level;
  let real = false;
  if (level > 0.03 && expr !== 'error' && audioEngine.getWaveform(spec, mode === 'listening' ? 'mic' : 'speak')) {
    let sum = 0;
    for (let i = 2; i < 40; i++) sum += spec[i];
    real = sum > 40;
  }
  for (let i = 0; i < 16; i++) {
    let tgt: number;
    if (real) {
      const lo = Math.floor(2 * Math.pow(1.28, i));
      const hi = Math.max(lo + 1, Math.floor(2 * Math.pow(1.28, i + 1)));
      let s = 0;
      for (let k = lo; k < hi; k++) s += spec[k];
      tgt = Math.min(1, (s / (hi - lo) / 255) * 1.7);
    } else {
      // Sem espectro (demo/erro): modulação por barra × envelope global — parece fala, não ruído.
      const w = 0.25 + 0.75 * Math.abs(Math.sin(t * (4 + i * 0.83) + i * 1.7));
      tgt = level * w * (0.65 + 0.35 * Math.sin(t * 2.3 + i * 0.4));
    }
    face.bars[i] = damp(face.bars[i], tgt, tgt > face.bars[i] ? 1 / 0.03 : 1 / 0.11, dt);
  }
}

export function stepFace(dt: number, expr: Expression, mode: SamuelMode): void {
  const target = FACE_TARGETS[expr];
  face.expr = expr;
  const p = face.p as unknown as Record<string, number>;
  const tg = target as unknown as Record<string, number | string>;
  for (const key of Object.keys(p)) p[key] = damp(p[key], tg[key] as number, target.lambda, dt);
  face.color.lerp(_target.set(target.color), 1 - Math.exp(-target.lambda * dt));

  stepBars(dt, mode, expr);

  const t = visual.time;
  face.blinkOpen = 1 - Math.sin(visual.blink * Math.PI) * 0.95; // mesma piscada do resto do sistema
  face.shakeY = p.shake * Math.sin(t * 46) * 0.006; // "tremor" da risada/erro
  face.strobe = 1 + p.strobe * ((Math.sin(t * 38) > 0 ? 1 : 0) - 0.85); // erro: pisca duro
}
