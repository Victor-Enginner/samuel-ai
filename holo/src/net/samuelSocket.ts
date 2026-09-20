/**
 * samuelSocket — cliente do WebSocket do backend (src/server.js). Fino de propósito:
 *   mensagem → interpretMessage() (puro, testado) → aplica os efeitos na store / motor de áudio.
 *
 * Mesma origem do servidor: o cookie de auth (HttpOnly) e a allowlist de Origin do WS funcionam sem config.
 * Em `vite dev` usa o proxy `/samuel-ws` (ver vite.config.ts), que reescreve o Origin.
 * Compartilha `samuelSessionId`/`voice` do localStorage com o app principal → mesma sessão e mesma memória.
 */
import { interpretMessage } from './protocol.ts';
import type { Effect } from './protocol.ts';
import { audioEngine } from '../audio/audioEngine.ts';
import { samuel } from '../state/SamuelState.ts';

let ws: WebSocket | null = null;
let retry: ReturnType<typeof setTimeout> | null = null;
let attempts = 0;
let stopped = false;

const ls = (k: string): string | null => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};

function sessionId(): string {
  return samuel().sessionId || ls('samuelSessionId') || '';
}

function wsUrl(): string {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const path = import.meta.env.DEV ? '/samuel-ws' : '';
  return `${proto}://${location.host}${path}?sessionId=${encodeURIComponent(sessionId())}`;
}

function apply(effects: Effect[]): void {
  const s = samuel();
  for (const e of effects) {
    switch (e.kind) {
      case 'signal':
        s.setSignal(e.key, e.value, e.ttlMs);
        break;
      case 'log':
        s.log(e.level, e.text);
        break;
      case 'session':
        s.setSession(e.id);
        try {
          localStorage.setItem('samuelSessionId', e.id);
        } catch {
          /* storage bloqueado: sessão só desta aba */
        }
        break;
      case 'audio':
        audioEngine.enqueue(e.data, e.mime);
        break;
      case 'stopAudio':
        audioEngine.stop();
        break;
      case 'token':
        s.appendReply(e.token);
        break;
      case 'navigate':
        window.setTimeout(() => location.assign(e.to), 700); // deixa a confirmação aparecer antes de trocar de tela
        break;
      case 'reply':
        s.setReply(e.text);
        break;
      case 'streamReset':
        s.resetReply();
        break;
      case 'tools':
        s.addTools(e.tools);
        break;
      case 'metrics':
        s.setMetrics(e);
        if (e.ttfaMs) s.log('metric', `1º áudio em ${Math.round(e.ttfaMs)} ms`);
        break;
      case 'expression':
        s.setExpression(e.name, e.ttlMs);
        break;
      case 'sttResult':
        s.setTranscript(e.text);
        sendChat(e.text, 'voice');
        break;
    }
  }
}

export function connectSocket(): void {
  stopped = false;
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
  const s = samuel();
  let sock: WebSocket;
  try {
    sock = new WebSocket(wsUrl());
  } catch (err) {
    s.log('error', `WebSocket indisponível: ${(err as Error).message}`);
    scheduleRetry();
    return;
  }
  ws = sock;
  sock.onopen = () => {
    if (ws !== sock) return;
    attempts = 0;
    samuel().setConnected(true);
    samuel().setDemo(false);
  };
  sock.onclose = () => {
    // Socket descartado (disconnectSocket / StrictMode remontando): não é uma queda real, não mexe no estado.
    if (ws !== sock) return;
    const wasConnected = samuel().connected;
    samuel().setConnected(false);
    // Sem backend? Após 2 tentativas liga o modo demo (painel de simulação) — o holograma segue utilizável.
    if (++attempts >= 2) samuel().setDemo(true);
    // Queda REAL (estava conectado): o "pensando" dependia de eventos que não virão mais → zera.
    // Não zerar em tentativas de reconexão falhas, senão o modo demo nunca consegue ficar "pensando".
    if (wasConnected) samuel().setSignal('thinking', false);
    scheduleRetry();
  };
  sock.onerror = () => sock.close();
  sock.onmessage = (ev) => {
    if (ws !== sock) return;
    try {
      apply(interpretMessage(JSON.parse(String(ev.data))));
    } catch (err) {
      console.warn('[samuelSocket] mensagem inválida:', (err as Error).message);
    }
  };
}

function scheduleRetry(): void {
  if (stopped || retry) return;
  const wait = Math.min(10000, 1500 * Math.max(1, attempts));
  retry = setTimeout(() => {
    retry = null;
    connectSocket();
  }, wait);
}

export function disconnectSocket(): void {
  stopped = true;
  if (retry) clearTimeout(retry);
  retry = null;
  ws?.close();
  ws = null;
}

function send(obj: Record<string, unknown>): boolean {
  if (ws?.readyState !== WebSocket.OPEN) return false;
  ws.send(JSON.stringify({ ...obj, sessionId: sessionId() }));
  return true;
}

/** Interrompe a fala/geração (barge-in): corta o áudio local NA HORA e avisa o servidor. */
export function bargeIn(reason = 'barge_in'): void {
  audioEngine.stop();
  send({ type: 'barge_in', reason });
}

/** Envia uma mensagem de chat. Retorna false se offline. */
export function sendChat(text: string, inputSource: 'text' | 'voice' = 'text'): boolean {
  const message = text.trim();
  if (!message) return false;
  if (samuel().signals.speaking || samuel().signals.thinking) bargeIn('new_user_message');
  const ok = send({
    type: 'chat',
    message,
    voice: ls('voice') || 'faber',
    ui: 'holo', // o servidor usa isto p/ saber que "modo holograma" já está ativo
    ...(inputSource === 'voice' ? { inputSource } : {}),
  });
  if (ok) {
    samuel().setTranscript(message);
    samuel().resetReply();
    samuel().log('info', `você: ${message.slice(0, 80)}`);
    // otimista: a UI reage já; o servidor confirma com { type: 'thinking' }
    samuel().setSignal('thinking', true);
  } else {
    samuel().log('warn', 'offline — mensagem não enviada');
  }
  return ok;
}

/** Fallback de STT no servidor (Whisper) para navegadores sem SpeechRecognition. */
export function requestServerStt(): boolean {
  return send({ type: 'stt_start', model: ls('whisperModel') || 'small' });
}

export function cancelServerStt(): void {
  send({ type: 'stt_cancel' });
}
