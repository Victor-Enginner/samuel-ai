/**
 * FallbackFace — se WebGL2 faltar/cair, o Samuel continua "vivo": olhos vermelhos + núcleo pulsante em CSS.
 * Reusa o MESMO motor (stepAudio/stepVisual), só que num rAF próprio e escrevendo variáveis CSS —
 * então estado, áudio e transições se comportam igual ao holograma 3D. Custo de GPU: praticamente zero.
 */
import { useEffect, useRef } from 'react';
import { stepAudio } from '../audio/levels.ts';
import { stepVisual, visual } from '../hologram/visual.ts';
import { samuel } from '../state/SamuelState.ts';

export function FallbackFace() {
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min((now - last) / 1000, 0.1);
      last = now;
      const { mode, power } = samuel();
      stepAudio(dt, mode);
      stepVisual(dt, mode, power);
      if (power === 'shutdown' && visual.revealT === 0) samuel().setPower('off');
      const el = root.current;
      if (!el) return;
      const c = visual.tint;
      el.style.setProperty('--tint', `${Math.round(c.r * 255)} ${Math.round(c.g * 255)} ${Math.round(c.b * 255)}`);
      el.style.setProperty('--core', String(Math.min(2, visual.core * visual.reveal)));
      el.style.setProperty('--eye', String(Math.min(2, visual.eyeIntensity * visual.reveal)));
      el.style.setProperty('--open', String(Math.max(0.08, visual.eyeOpen)));
      el.style.setProperty('--gx', `${visual.gazeX * 6}px`);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div ref={root} className="fb" role="img" aria-label="Samuel (modo simplificado)">
      <div className="fb-eyes">
        <i />
        <i />
      </div>
      <div className="fb-core" />
      <div className="fb-note">WebGL indisponível — modo simplificado</div>
    </div>
  );
}
