/**
 * Waveform — barras de espectro do HUD (Canvas 2D, ~0 custo). Mostra a fonte ativa:
 * ouvindo → microfone; falando → voz do Samuel; senão uma linha "respirando".
 * Sem analyser real (modo demo) desenha barras sintéticas moduladas por audioBus.level.
 */
import { useEffect, useRef } from 'react';
import { audioEngine } from '../audio/audioEngine.ts';
import { audioBus } from '../audio/levels.ts';
import { samuel } from '../state/SamuelState.ts';

const BARS = 36;

export function Waveform({ width = 190, height = 40 }: { width?: number; height?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.scale(dpr, dpr);

    const buf = new Uint8Array(512) as Uint8Array<ArrayBuffer>;
    let raf = 0;
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      const { mode } = samuel();
      const src = mode === 'listening' ? 'mic' : 'speak';
      const real = audioEngine.getWaveform(buf, src) && (mode === 'listening' || mode === 'speaking') && audioBus.level > 0.02;
      const accent = getComputedStyle(canvas).getPropertyValue('--accent').trim() || '#ff2d55';

      ctx.clearRect(0, 0, width, height);
      const bw = width / BARS;
      for (let i = 0; i < BARS; i++) {
        let v: number;
        if (real) {
          // agrupa os primeiros ~60% dos bins (voz vive abaixo de ~6 kHz)
          const idx = Math.floor(Math.pow(i / BARS, 1.6) * 200) + 1;
          v = buf[idx] / 255;
        } else {
          const t = now / 1000;
          const wobble = 0.5 + 0.5 * Math.sin(t * 5 + i * 0.7) * Math.sin(t * 2.3 + i * 0.31);
          v = audioBus.level > 0.02 ? audioBus.level * wobble * (1 - Math.abs(i - BARS / 2) / BARS) * 1.6 : 0.04 + 0.03 * Math.sin(t * 1.6 + i * 0.4);
        }
        const h = Math.max(2, Math.min(1, v) * height);
        ctx.fillStyle = accent;
        ctx.globalAlpha = 0.35 + 0.65 * Math.min(1, v * 1.5);
        ctx.fillRect(i * bw + 1, (height - h) / 2, Math.max(1, bw - 2), h);
      }
      ctx.globalAlpha = 1;
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [width, height]);

  return <canvas ref={ref} className="wave" style={{ width, height }} aria-hidden="true" />;
}
