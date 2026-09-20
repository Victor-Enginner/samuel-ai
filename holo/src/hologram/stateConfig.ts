/**
 * Tabela de "personalidade visual" por estado. É a ÚNICA fonte de verdade estética:
 * o driver interpola (exponencial) de um alvo para outro, então TODAS as transições são suaves
 * e mexer no visual de um estado = editar UMA linha aqui, sem tocar em shader nem componente.
 *
 * Como ler os grupos:
 *  - eye*    : olhos vermelhos (intensidade emissiva, abertura da pálpebra, pupila, flicker orgânico, strobe, varredura)
 *  - core*   : núcleo de magma no peito (base, quanto segue o áudio, batimento, irregularidade, strobe)
 *  - scan*   : scanlines/contornos do corpo holográfico
 *  - glitch* : instabilidade de projeção (freq. de rajadas, força, ruído contínuo)
 *  - particleSpeed, converge : poeira volumétrica (velocidade; 1 = converge para o centro)
 *  - bloom/aberration   : pós-processamento
 */
import type { SamuelMode } from '../state/deriveState.ts';

export interface StateTarget {
  tint: string;
  rim: string;
  lambda: number; // velocidade de convergência ao ENTRAR neste estado (1/s). Alto = snap.

  eyeIntensity: number;
  eyeOpen: number;
  pupil: number;
  eyeFlicker: number;
  eyeStrobe: number;
  eyeScan: number;
  eyeAudio: number;

  coreBase: number;
  coreAudio: number;
  coreBeat: number;
  coreIrregular: number;
  coreStrobe: number;

  scanSpeed: number;
  scanDensity: number;
  flicker: number;

  glitchRate: number;
  glitchAmt: number;
  glitchBase: number;

  particleSpeed: number;
  converge: number;

  bloom: number;
  aberration: number;
  breath: number;
  mouth: number; // quanto a mandíbula/boca segue o áudio
  wave: number; // ondas no chão
}

export const STATE_TARGETS: Record<SamuelMode, StateTarget> = {
  // Respiração lenta, olhos em meia-luz, pulso fraco (batimento).
  idle: {
    tint: '#ff2d55', rim: '#ff2bd6', lambda: 2.6,
    eyeIntensity: 0.85, eyeOpen: 0.5, pupil: 0.45, eyeFlicker: 0.1, eyeStrobe: 0, eyeScan: 0, eyeAudio: 0,
    coreBase: 0.22, coreAudio: 0, coreBeat: 0.55, coreIrregular: 0, coreStrobe: 0,
    scanSpeed: 1.2, scanDensity: 64, flicker: 0.05,
    glitchRate: 0.12, glitchAmt: 0.45, glitchBase: 0,
    particleSpeed: 0.5, converge: 0,
    bloom: 0.9, aberration: 0.0009, breath: 1, mouth: 0, wave: 0.15,
  },
  // Olhos intensificam, partículas convergem, pulso segue o MICROFONE.
  listening: {
    tint: '#ff4a6e', rim: '#ff5ae0', lambda: 5,
    eyeIntensity: 1.6, eyeOpen: 0.95, pupil: 0.82, eyeFlicker: 0.04, eyeStrobe: 0, eyeScan: 0, eyeAudio: 0.4,
    coreBase: 0.3, coreAudio: 1.0, coreBeat: 0.15, coreIrregular: 0, coreStrobe: 0,
    scanSpeed: 1.6, scanDensity: 68, flicker: 0.04,
    glitchRate: 0.05, glitchAmt: 0.3, glitchBase: 0,
    particleSpeed: 0.9, converge: 0.85,
    bloom: 1.1, aberration: 0.0007, breath: 0.7, mouth: 0, wave: 0.6,
  },
  // Glitches rápidos, scanlines aceleram, pulso irregular, cor desvia para CIANO, pupila "varre" de lado a lado.
  thinking: {
    tint: '#19e6ff', rim: '#7a5cff', lambda: 6,
    eyeIntensity: 1.2, eyeOpen: 0.8, pupil: 0.28, eyeFlicker: 0.35, eyeStrobe: 0, eyeScan: 1, eyeAudio: 0,
    coreBase: 0.35, coreAudio: 0, coreBeat: 0, coreIrregular: 0.9, coreStrobe: 0,
    scanSpeed: 5.5, scanDensity: 84, flicker: 0.14,
    glitchRate: 3.5, glitchAmt: 0.8, glitchBase: 0.12,
    particleSpeed: 2.4, converge: 0.15,
    bloom: 1.05, aberration: 0.0022, breath: 0.4, mouth: 0, wave: 0.3,
  },
  // Pulso do peito e boca seguem o WAVEFORM da voz; olhos brilham mais forte.
  speaking: {
    tint: '#ff2a5f', rim: '#ff2bd6', lambda: 7,
    eyeIntensity: 1.35, eyeOpen: 0.85, pupil: 0.55, eyeFlicker: 0.06, eyeStrobe: 0, eyeScan: 0, eyeAudio: 0.7,
    coreBase: 0.3, coreAudio: 1.25, coreBeat: 0, coreIrregular: 0, coreStrobe: 0,
    scanSpeed: 2.2, scanDensity: 64, flicker: 0.05,
    glitchRate: 0.35, glitchAmt: 0.5, glitchBase: 0,
    particleSpeed: 1.2, converge: 0,
    bloom: 1.25, aberration: 0.0011, breath: 0.6, mouth: 1, wave: 1,
  },
  // Pulso vermelho estroboscópico + glitch pesado.
  error: {
    tint: '#ff0a1a', rim: '#ff0a3c', lambda: 14,
    eyeIntensity: 1.9, eyeOpen: 1, pupil: 0.2, eyeFlicker: 0.3, eyeStrobe: 1, eyeScan: 0, eyeAudio: 0,
    coreBase: 0.4, coreAudio: 0, coreBeat: 0, coreIrregular: 0, coreStrobe: 1,
    scanSpeed: 9, scanDensity: 104, flicker: 0.35,
    glitchRate: 10, glitchAmt: 1, glitchBase: 0.35,
    particleSpeed: 3, converge: 0,
    bloom: 1.6, aberration: 0.006, breath: 0, mouth: 0, wave: 0,
  },
};

export type NumericParams = Omit<StateTarget, 'tint' | 'rim' | 'lambda'>;
