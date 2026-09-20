/**
 * DebugPanel — força cada estado/expressão e escolhe qualidade e look. Aparece no modo demo (sem backend) ou com `?debug`.
 * Útil para calibrar o visual sem precisar provocar o Samuel de verdade.
 */
import { useSamuelStore } from '../state/SamuelState.ts';
import type { Look, Quality, SamuelMode, SttEngine } from '../state/SamuelState.ts';
import { EXPRESSIONS } from '../state/deriveExpression.ts';
import type { Expression } from '../state/deriveExpression.ts';
import { forceMode } from '../net/demo.ts';

const MODES: Array<[SamuelMode, string]> = [
  ['idle', 'IDLE'],
  ['listening', 'OUVINDO'],
  ['thinking', 'PENSANDO'],
  ['speaking', 'FALANDO'],
  ['error', 'ERRO'],
];
const EXPR_LABEL: Record<Expression, string> = {
  neutral: 'NEUTRO',
  listening: 'ATENTO',
  thinking: 'PENSATIVO',
  speaking: 'FALA',
  happy: 'FELIZ',
  laughing: 'RINDO',
  angry: 'BRAVO',
  imagining: 'IMAGINANDO',
  analyzing: 'ANALISANDO',
  error: 'FALHA',
};
const QUALITIES: Quality[] = ['high', 'medium', 'low'];
const STTS: Array<[SttEngine, string]> = [
  ['browser', 'NAVEGADOR'],
  ['whisper', 'WHISPER LOCAL'],
];
const LOOKS: Array<[Look, string]> = [
  ['robot', 'ROBÔ'],
  ['hologram', 'HOLOGRAMA'],
];

export function DebugPanel() {
  const mode = useSamuelStore((s) => s.mode);
  const expression = useSamuelStore((s) => s.expression);
  const quality = useSamuelStore((s) => s.quality);
  const look = useSamuelStore((s) => s.look);
  const setQuality = useSamuelStore((s) => s.setQuality);
  const setLook = useSamuelStore((s) => s.setLook);
  const stt = useSamuelStore((s) => s.stt);
  const setStt = useSamuelStore((s) => s.setStt);
  const setExpression = useSamuelStore((s) => s.setExpression);
  return (
    <div className="debug" role="group" aria-label="Simulação de estados">
      <div className="debug-row">
        <span className="debug-title">ESTADO</span>
        {MODES.map(([m, label]) => (
          <button key={m} data-on={mode === m} onClick={() => forceMode(m)}>
            {label}
          </button>
        ))}
        <span className="debug-sep" />
        {LOOKS.map(([l, label]) => (
          <button key={l} data-on={look === l} onClick={() => setLook(l)}>
            {label}
          </button>
        ))}
        <span className="debug-sep" />
        {QUALITIES.map((q) => (
          <button key={q} data-on={quality === q} onClick={() => setQuality(q)}>
            {q.toUpperCase()}
          </button>
        ))}
      </div>
      <div className="debug-row">
        <span className="debug-title">VOZ</span>
        {STTS.map(([e, label]) => (
          <button key={e} data-on={stt === e} onClick={() => setStt(e)}>
            {label}
          </button>
        ))}
      </div>
      {look === 'robot' && (
        <div className="debug-row">
          <span className="debug-title">ROSTO</span>
          {EXPRESSIONS.filter((e) => e !== 'error' && e !== 'speaking' && e !== 'listening').map((e) => (
            <button key={e} data-on={expression === e} onClick={() => setExpression(expression === e ? null : e, 60000)}>
              {EXPR_LABEL[e]}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
