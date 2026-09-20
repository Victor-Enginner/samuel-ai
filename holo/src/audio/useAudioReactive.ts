/**
 * useAudioReactive — hook R3F: a cada frame amostra TTS + microfone (AnalyserNode → RMS/FFT),
 * compensa a latência de saída e devolve o `audioBus` suavizado (objeto MUTÁVEL e estável).
 *
 * Uso dentro de <Canvas>:
 *   const bus = useAudioReactive();
 *   useFrame(() => { material.uniforms.uAudio.value = bus.level; });
 *
 * IMPORTANTE: monte UMA vez só (o VisualDriver faz isso). `sample()` alimenta o histórico de compensação
 * de latência e o auto-ganho; dois chamadores no mesmo frame distorceriam ambos. Os demais componentes
 * apenas LEEM `bus`/`visual`.
 *
 * Prioridade negativa: roda antes dos componentes que consomem os valores.
 */
import { useFrame } from '@react-three/fiber';
import { audioBus, stepAudio } from './levels.ts';
import type { AudioBus } from './levels.ts';
import { samuel } from '../state/SamuelState.ts';

export function useAudioReactive(): AudioBus {
  useFrame((_, dt) => stepAudio(Math.min(dt, 0.1), samuel().mode), -20);
  return audioBus;
}
