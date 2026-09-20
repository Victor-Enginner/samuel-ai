/**
 * InputBar — transcrição, botão de microfone com waveform e campo de texto.
 * Online → mensagens vão ao Samuel (WS). Offline (modo demo) → turno simulado, para a UI seguir demonstrável.
 */
import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { useSamuelStore } from '../state/SamuelState.ts';
import { audioEngine } from '../audio/audioEngine.ts';
import { sendChat, bargeIn } from '../net/samuelSocket.ts';
import { toggleListening } from '../net/voiceInput.ts';
import { runDemoTurn } from '../net/demo.ts';
import { Waveform } from './Waveform.tsx';

export function InputBar() {
  const [text, setText] = useState('');
  const mode = useSamuelStore((s) => s.mode);
  const transcript = useSamuelStore((s) => s.transcript);
  const reply = useSamuelStore((s) => s.reply);
  const connected = useSamuelStore((s) => s.connected);
  const busy = mode === 'thinking' || mode === 'speaking';
  const caps = useRef<HTMLDivElement>(null);
  // resposta longa: mantém o fim visível enquanto chega (a área rola)
  useEffect(() => {
    if (caps.current) caps.current.scrollTop = caps.current.scrollHeight;
  }, [reply]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    audioEngine.ensure(); // o Enter/clique também é um gesto válido para o áudio
    if (connected) sendChat(t);
    else runDemoTurn(t);
    setText('');
  };

  return (
    <footer className="dock">
      <div className="captions" aria-live="polite" ref={caps}>
        {transcript && <p className="cap-user"><b>VOCÊ</b> {transcript}</p>}
        {reply && <p className="cap-ai"><b>SAMUEL</b> {reply}</p>}
      </div>

      <form className="bar" onSubmit={submit}>
        <button type="button" className="mic" data-active={mode === 'listening'} onClick={() => void toggleListening()} aria-label={mode === 'listening' ? 'Parar de ouvir' : 'Falar com o Samuel'} title="Falar (clique de novo para parar)">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 2a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z" />
            <path d="M19 10v1a7 7 0 0 1-14 0v-1M12 18v4M8 22h8" />
          </svg>
        </button>
        <Waveform />
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder={connected ? 'Fale ou digite para o Samuel…' : 'Modo demo — digite algo…'} aria-label="Mensagem" autoComplete="off" spellCheck={false} />
        {busy ? (
          <button type="button" className="send stop" onClick={() => (connected ? bargeIn('user_stop') : audioEngine.stop())} aria-label="Interromper">
            PARAR
          </button>
        ) : (
          <button type="submit" className="send" disabled={!text.trim()}>
            ENVIAR
          </button>
        )}
      </form>
    </footer>
  );
}
