/**
 * CyberpunkHUD — moldura da interface. O holograma (children) ocupa o fundo inteiro; o HUD flutua por cima
 * com `pointer-events: none` (só os controles reais capturam clique), então o rosto nunca fica "bloqueado".
 *
 * Layout:  cabeçalho ─ [ RACIOCÍNIO | (holograma) | FERRAMENTAS · TELEMETRIA · MEMÓRIA ] ─ transcrição + entrada
 * O atributo `data-mode` no contêiner troca a cor de acento (CSS variables) → todo o HUD acompanha o estado.
 */
import type { ReactNode } from 'react';
import { useSamuelStore } from '../state/SamuelState.ts';
import type { SamuelMode } from '../state/SamuelState.ts';
import { audioEngine } from '../audio/audioEngine.ts';
import { stopListening } from '../net/voiceInput.ts';
import { ReasoningLog, SystemPanel } from './Panels.tsx';
import { InputBar } from './InputBar.tsx';
import { BootSequence } from './BootSequence.tsx';
import { DebugPanel } from './DebugPanel.tsx';
import './hud.css';

const LABEL: Record<SamuelMode, string> = {
  idle: 'EM ESPERA',
  listening: 'OUVINDO',
  thinking: 'PROCESSANDO',
  speaking: 'FALANDO',
  error: 'FALHA',
};

export function CyberpunkHUD({ children }: { children: ReactNode }) {
  const mode = useSamuelStore((s) => s.mode);
  const power = useSamuelStore((s) => s.power);
  const connected = useSamuelStore((s) => s.connected);
  const demo = useSamuelStore((s) => s.demo);
  const setPower = useSamuelStore((s) => s.setPower);
  const online = power === 'online';
  const showDebug = demo || new URLSearchParams(location.search).has('debug');

  const shutdown = () => {
    stopListening();
    audioEngine.stop();
    setPower('shutdown');
  };

  return (
    <div className="hud" data-mode={mode} data-power={power} data-debug={online && showDebug}>
      <div className="stage">{children}</div>
      <div className="scan" aria-hidden="true" />

      <header className="top">
        <div className="brand">
          SAMUEL<span>.AI</span>
        </div>
        <div className="state" aria-live="polite">
          <i className="state-dot" />
          {online || power === 'shutdown' ? LABEL[mode] : 'OFFLINE'}
        </div>
        <div className="top-right">
          <span className="link" data-ok={connected}>
            <i /> {connected ? 'ENLACE ATIVO' : demo ? 'MODO DEMO' : 'CONECTANDO…'}
          </span>
          <a className="power chat-link" href="/" title="Voltar ao chat (ou diga: voltar ao chat)">
            CHAT
          </a>
          {online && (
            <button className="power" onClick={shutdown} aria-label="Desligar Samuel" title="Desligar">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <path d="M12 3v8M6.3 6.6a8 8 0 1 0 11.4 0" />
              </svg>
            </button>
          )}
        </div>
      </header>

      {online && (
        <>
          <ReasoningLog />
          <SystemPanel />
          <InputBar />
          {showDebug && <DebugPanel />}
        </>
      )}
      <BootSequence />
    </div>
  );
}
