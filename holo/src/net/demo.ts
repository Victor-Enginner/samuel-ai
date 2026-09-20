/**
 * demo — simulação local para quando NÃO há backend (ou para mostrar/depurar os estados).
 * Nada aqui fala com o servidor. Usa o mesmo caminho real (sinais → store → visual), só que sintético,
 * então o que se vê no modo demo é exatamente o que o sistema faz com dados reais.
 */
import { audioEngine } from '../audio/audioEngine.ts';
import { samuel } from '../state/SamuelState.ts';
import type { SamuelMode } from '../state/SamuelState.ts';

const DEMO_MS = 6000;

/** Força um estado (painel de debug): liga só os sinais que o definem e agenda a volta ao idle. */
export function forceMode(mode: SamuelMode): void {
  const s = samuel();
  audioEngine.stop();
  audioEngine.stopMic();
  for (const k of ['error', 'speaking', 'thinking', 'listening'] as const) s.setSignal(k, false);
  switch (mode) {
    case 'listening':
      s.setSignal('listening', true, DEMO_MS);
      audioEngine.simulate('mic', DEMO_MS);
      break;
    case 'thinking':
      s.setSignal('thinking', true, DEMO_MS);
      break;
    case 'speaking':
      audioEngine.simulate('speak', DEMO_MS);
      break;
    case 'error':
      s.setSignal('error', true, 2600);
      s.log('error', 'erro simulado');
      break;
    case 'idle':
      break;
  }
}

/** Um turno de conversa falso: pensa → fala → volta a idle. */
export function runDemoTurn(userText: string): void {
  const s = samuel();
  s.setTranscript(userText);
  s.resetReply();
  s.log('info', `você: ${userText.slice(0, 80)}`);
  s.setSignal('thinking', true);
  s.log('step', '[demo] roteando para o perfil "fast"…');
  const reply = 'Modo demonstração: eu ainda não estou conectado ao meu núcleo cognitivo, mas é assim que eu falo com você.';
  window.setTimeout(() => {
    samuel().log('step', '[demo] resposta pronta — sintetizando voz');
    samuel().setSignal('thinking', false);
    audioEngine.simulate('speak', 4200);
    let i = 0;
    const tick = window.setInterval(() => {
      const chunk = reply.slice(i, i + 4);
      if (!chunk) return window.clearInterval(tick);
      samuel().appendReply(chunk);
      i += 4;
    }, 45);
  }, 1500);
}
