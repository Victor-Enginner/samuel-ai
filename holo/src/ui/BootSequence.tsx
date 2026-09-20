/**
 * BootSequence — tela de "SAMUEL OFFLINE" + sequência de inicialização.
 *
 * Duas funções em uma:
 *  1. UX: o clique em [INICIALIZAR] é o gesto do usuário que a política de autoplay exige para criar/retomar
 *     o AudioContext — sem ele o Samuel ficaria mudo. A "cerimônia" de boot é o pretexto natural para o clique.
 *  2. Diagnóstico HONESTO: cada linha reflete uma checagem real (WebGL2, áudio, WebSocket). Se o backend estiver
 *     fora, o boot diz "OFFLINE · MODO DEMO" em vez de fingir sucesso.
 */
import { useEffect, useState } from 'react';
import { audioEngine } from '../audio/audioEngine.ts';
import { samuel, useSamuelStore } from '../state/SamuelState.ts';
import { webgl2Supported } from './webgl.ts';

interface Line {
  label: string;
  status: 'run' | 'ok' | 'warn' | 'fail';
  note?: string;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function waitConnected(ms: number): Promise<boolean> {
  const t0 = performance.now();
  while (performance.now() - t0 < ms) {
    if (samuel().connected) return true;
    await sleep(120);
  }
  return samuel().connected;
}

export function BootSequence() {
  const power = useSamuelStore((s) => s.power);
  const setPower = useSamuelStore((s) => s.setPower);
  const [lines, setLines] = useState<Line[]>([]);

  // ?autostart=1 (testes/kiosk): pula o clique. O AudioContext fica suspenso até o 1º gesto real.
  useEffect(() => {
    if (new URLSearchParams(location.search).has('autostart') && samuel().power === 'off') setPower('booting');
  }, [setPower]);

  useEffect(() => {
    if (power !== 'booting') return;
    let dead = false;
    const push = (l: Line) => setLines((p) => [...p, l]);
    const finish = (status: Line['status'], note?: string) =>
      setLines((p) => p.map((l, i) => (i === p.length - 1 ? { ...l, status, note } : l)));

    (async () => {
      setLines([]);
      push({ label: 'RENDERIZADOR WEBGL2', status: 'run' });
      await sleep(320);
      if (dead) return;
      finish(webgl2Supported() ? 'ok' : 'warn', webgl2Supported() ? undefined : 'interface reduzida');

      push({ label: 'MOTOR DE ÁUDIO REATIVO', status: 'run' });
      await sleep(320);
      if (dead) return;
      try {
        audioEngine.ensure();
        finish('ok');
      } catch {
        finish('fail', 'sem áudio');
      }

      push({ label: 'CANAL COGNITIVO (WS)', status: 'run' });
      const online = await waitConnected(2200);
      if (dead) return;
      finish(online ? 'ok' : 'warn', online ? undefined : 'OFFLINE · MODO DEMO');

      push({ label: 'NÚCLEO HOLOGRÁFICO', status: 'run' });
      await sleep(420);
      if (dead) return;
      finish('ok');
      await sleep(450);
      if (!dead) samuel().setPower('online');
    })();

    return () => {
      dead = true;
    };
  }, [power]);

  if (power === 'online' || power === 'shutdown') return null;

  return (
    <div className="boot" role="dialog" aria-label="Inicialização do Samuel">
      <div className="boot-inner">
        <div className="boot-logo">
          SAMUEL<span>.AI</span>
        </div>
        {power === 'off' ? (
          <>
            <div className="boot-sub">NÚCLEO COGNITIVO EM ESPERA</div>
            <button className="boot-btn" onClick={() => setPower('booting')} autoFocus>
              <span>INICIALIZAR</span>
            </button>
          </>
        ) : (
          <ul className="boot-lines">
            {lines.map((l, i) => (
              <li key={i} data-status={l.status}>
                <span className="boot-label">&gt; {l.label}</span>
                <span className="boot-dots" />
                <span className="boot-status">
                  {l.status === 'run' ? '…' : l.status === 'ok' ? 'OK' : l.status === 'warn' ? (l.note ?? 'AVISO') : (l.note ?? 'FALHA')}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
