/**
 * visual — o "estado visual" do holograma, mutável e atualizado UMA vez por frame (stepVisual).
 *
 * Fluxo por frame:
 *   modo (store) ──► alvo em STATE_TARGETS ──► amortecimento exponencial ──► `visual.p` (parâmetros suaves)
 *   audioBus + relógio ──► valores DERIVADOS (pulso do núcleo, brilho dos olhos, boca, glitch, olhar)
 * Os componentes 3D só leem `visual` no próprio useFrame e escrevem em uniforms. Zero React no caminho quente.
 */
import { Color } from 'three';
import { STATE_TARGETS } from './stateConfig.ts';
import type { NumericParams } from './stateConfig.ts';
import { audioBus } from '../audio/levels.ts';
import type { SamuelMode } from '../state/deriveState.ts';
import type { Power } from '../state/SamuelState.ts';

const idle = STATE_TARGETS.idle;
const { tint: _t, rim: _r, lambda: _l, ...idleNumeric } = idle;

export const visual = {
  time: 0,
  mode: 'idle' as SamuelMode,
  modeAge: 0, // segundos desde a última troca de estado

  p: { ...idleNumeric } as NumericParams, // parâmetros interpolados
  tint: new Color(idle.tint),
  rim: new Color(idle.rim),

  // derivados (finais, prontos para uniform)
  glitch: 0,
  burst: 0,
  eyeIntensity: 0,
  eyeOpen: 0,
  pupil: 0,
  gazeX: 0,
  gazeY: 0,
  core: 0,
  mouth: 0,
  bloom: 1,
  aberration: 0,
  particleSpeed: 1,
  converge: 0,

  revealT: 0, // progresso linear 0..1
  reveal: 0, // com easing

  // internos
  gazeTX: 0,
  gazeTY: 0,
  nextSaccade: 0,
  nextBlink: 2,
  blink: 0,
};

const _tint = new Color();
const _rim = new Color();

const hash = (x: number) => {
  const s = Math.sin(x * 127.1) * 43758.5453;
  return s - Math.floor(s);
};
/** Ruído 1D barato e suave (soma de senos incomensuráveis), ~[-1,1]. */
const n1 = (t: number) => (Math.sin(t * 1.7) + Math.sin(t * 2.9 + 1.3) + Math.sin(t * 4.1 + 2.1)) / 3;
const damp = (cur: number, target: number, lambda: number, dt: number) => cur + (target - cur) * (1 - Math.exp(-lambda * dt));
const easeInOut = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

/** Batimento "lub-dub" (0..~1.4) a ~54 bpm. */
function heartbeat(t: number): number {
  const ph = (t * 0.9) % 1;
  const lub = Math.exp(-Math.pow((ph - 0.05) / 0.05, 2));
  const dub = 0.6 * Math.exp(-Math.pow((ph - 0.25) / 0.06, 2));
  return lub + dub;
}

export function stepVisual(dt: number, mode: SamuelMode, power: Power): void {
  const v = visual;
  v.time += dt;
  const t = v.time;

  if (mode !== v.mode) {
    v.mode = mode;
    v.modeAge = 0;
    // Toda troca de estado dispara uma "rajada" de glitch: a transição SE VÊ, não só muda de cor.
    v.burst = mode === 'thinking' || mode === 'error' ? 1 : 0.6;
  }
  v.modeAge += dt;

  // ── 1) interpolação dos parâmetros rumo ao alvo do estado atual ──
  const target = STATE_TARGETS[mode];
  const lam = target.lambda;
  const p = v.p as unknown as Record<string, number>;
  const tg = target as unknown as Record<string, number | string>;
  for (const key of Object.keys(p)) p[key] = damp(p[key], tg[key] as number, lam, dt);
  const kc = 1 - Math.exp(-lam * dt);
  v.tint.lerp(_tint.set(target.tint), kc);
  v.rim.lerp(_rim.set(target.rim), kc);

  // ── 2) valores derivados ──
  const level = audioBus.level;
  const strobe = Math.sin(t * 38) > 0 ? 1 : 0;

  // Núcleo de magma: soma ponderada de 5 "fontes" — cada estado liga as suas (pesos em StateTarget).
  const irregular = 0.5 + 0.5 * n1(t * 6) + (hash(Math.floor(t * 9)) > 0.9 ? 0.5 : 0);
  v.core =
    p.coreBase +
    p.coreBeat * heartbeat(t) +
    p.coreAudio * level +
    p.coreIrregular * irregular * 0.6 +
    p.coreStrobe * strobe * 1.2;

  // Piscada aleatória (a cada 2–6 s, ~140 ms).
  if (t >= v.nextBlink) {
    v.blink = 1;
    v.nextBlink = t + 2 + Math.random() * 4;
  }
  v.blink = Math.max(0, v.blink - dt / 0.14);
  const blinkOpen = 1 - Math.sin(v.blink * Math.PI) * 0.92;

  // Olhar: sacadas aleatórias (idle/ouvindo) ou varredura horizontal (pensando).
  if (t >= v.nextSaccade) {
    v.gazeTX = (Math.random() - 0.5) * 0.7;
    v.gazeTY = (Math.random() - 0.5) * 0.35;
    v.nextSaccade = t + 0.5 + Math.random() * 2.2;
  }
  const scan = p.eyeScan; // 0..1
  const gx = v.gazeTX * (1 - scan) + Math.sin(t * 3.4) * 0.85 * scan;
  v.gazeX = damp(v.gazeX, gx, 16, dt);
  v.gazeY = damp(v.gazeY, v.gazeTY * (1 - scan), 16, dt);

  const flick = 1 + p.eyeFlicker * (n1(t * 11) + 0.6 * n1(t * 27 + 4));
  const strobeMix = 1 + p.eyeStrobe * (strobe * 1.0 - 0.9); // strobe → 0.1..1.1
  v.eyeIntensity = Math.max(0, (p.eyeIntensity + p.eyeAudio * audioBus.speak * 0.9 + p.eyeAudio * audioBus.mic * 0.5) * flick * strobeMix);
  v.eyeOpen = p.eyeOpen * blinkOpen;
  v.pupil = p.pupil;

  // Boca/mandíbula segue a energia da voz; graves abrem mais (vogais abertas).
  v.mouth = Math.min(1, p.mouth * (audioBus.speak * 0.8 + audioBus.bass * 0.35));

  // Glitch: rajadas aleatórias com taxa/força do estado + decaimento rápido da rajada.
  if (Math.random() < p.glitchRate * dt) v.burst = Math.max(v.burst, 0.5 + Math.random() * 0.5);
  v.burst = Math.max(0, v.burst - dt / 0.28);
  v.glitch = Math.min(1, p.glitchBase + v.burst * p.glitchAmt + audioBus.treble * 0.12 * p.mouth);

  v.bloom = p.bloom + level * 0.35;
  v.aberration = p.aberration + v.burst * 0.004 * p.glitchAmt;
  v.particleSpeed = p.particleSpeed;
  v.converge = p.converge;

  // ── 3) materialização (boot/shutdown) ──
  const wantOn = power === 'online';
  const dur = wantOn ? 2.6 : 1.0;
  const dir = wantOn ? 1 : -1;
  v.revealT = Math.min(1, Math.max(0, v.revealT + (dir * dt) / dur));
  v.reveal = easeInOut(v.revealT);
}
