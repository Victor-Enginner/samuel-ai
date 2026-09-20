/**
 * Painéis laterais do HUD.
 *  - ReasoningLog : trilha do raciocínio (eventos `update`/`router_status`/erros do backend), mais novo embaixo.
 *  - SystemPanel  : ferramentas usadas, métricas de voz e memória.
 *
 * MEMÓRIA: o protocolo WS atual NÃO emite eventos de memória (recall/gravação). Em vez de inventar dados,
 * o painel mostra "sem eventos" — a Fase 4 do plano é criar `memory_recall` no backend e ligar aqui.
 */
import { useEffect, useRef } from 'react';
import { useSamuelStore } from '../state/SamuelState.ts';

const two = (n: number) => String(n).padStart(2, '0');
const clock = (t: number) => {
  const d = new Date(t);
  return `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
};

export function ReasoningLog() {
  const logs = useSamuelStore((s) => s.logs);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [logs.length]);

  return (
    <section className="panel panel-left" aria-label="Raciocínio">
      <h2 className="panel-title">RACIOCÍNIO</h2>
      <div className="log" role="log" aria-live="polite">
        {logs.length === 0 && <div className="log-empty">aguardando atividade…</div>}
        {logs.map((l) => (
          <div key={l.id} className="log-row" data-level={l.level}>
            <time>{clock(l.t)}</time>
            <span>{l.text}</span>
          </div>
        ))}
        <div ref={end} />
      </div>
    </section>
  );
}

export function SystemPanel() {
  const tools = useSamuelStore((s) => s.tools);
  const metrics = useSamuelStore((s) => s.metrics);
  const connected = useSamuelStore((s) => s.connected);
  const session = useSamuelStore((s) => s.sessionId);

  return (
    <section className="panel panel-right" aria-label="Sistema">
      <h2 className="panel-title">FERRAMENTAS ATIVAS</h2>
      <div className="chips">
        {tools.length === 0 ? <span className="dim">nenhuma nesta sessão</span> : tools.map((t) => <span key={t} className="chip">{t}</span>)}
      </div>

      <h2 className="panel-title">TELEMETRIA DE VOZ</h2>
      <dl className="kv">
        <dt>1º token</dt>
        <dd>{metrics.firstTokenMs ? `${Math.round(metrics.firstTokenMs)} ms` : '—'}</dd>
        <dt>1º áudio</dt>
        <dd>{metrics.ttfaMs ? `${Math.round(metrics.ttfaMs)} ms` : '—'}</dd>
        <dt>enlace</dt>
        <dd data-ok={connected}>{connected ? 'ONLINE' : 'OFFLINE'}</dd>
        <dt>sessão</dt>
        <dd className="mono-sm">{session ? session.slice(-8) : '—'}</dd>
      </dl>

      <h2 className="panel-title">MEMÓRIA</h2>
      <div className="dim">sem eventos — o backend ainda não publica recall/gravação de memória.</div>
    </section>
  );
}
