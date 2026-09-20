/**
 * Tradutor PURO do protocolo WebSocket do Samuel (src/server.js) → "efeitos" declarativos.
 *
 * Separar "interpretar" de "executar" deixa a tradução testável sem WebSocket/DOM e mantém
 * samuelSocket.ts burro: ele só aplica os efeitos na store e no motor de áudio.
 * Mensagens desconhecidas viram lista vazia (o backend pode evoluir sem quebrar o holograma).
 */
import type { Signals } from '../state/deriveState.ts';
import type { Expression } from '../state/deriveExpression.ts';

export type LogLevel = 'info' | 'step' | 'warn' | 'error' | 'metric';

export type Effect =
  | { kind: 'signal'; key: keyof Signals; value: boolean; ttlMs?: number }
  | { kind: 'log'; level: LogLevel; text: string }
  | { kind: 'session'; id: string }
  | { kind: 'audio'; data: string; mime: string }
  | { kind: 'stopAudio' }
  | { kind: 'token'; token: string }
  | { kind: 'streamReset' }
  | { kind: 'tools'; tools: string[] }
  | { kind: 'metrics'; ttfaMs?: number; firstTokenMs?: number }
  | { kind: 'sttResult'; text: string }
  | { kind: 'expression'; name: Expression; ttlMs: number }
  | { kind: 'reply'; text: string }
  | { kind: 'navigate'; to: string };

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

// Pistas no TEXTO da resposta (o backend não emite emoção): risada e emojis alegres. Heurística barata e explícita.
const LAUGH_RE = /(?:\b(?:ha){2,}|\bkkk+|\brsrs|\bhehe|😂|🤣)/i;
const HAPPY_RE = /(?:😊|🙂|😄|😁|😀|🥳|🎉)/u;

/** Pistas de emoção no TEXTO (risada tem prioridade sobre alegria). */
function expressionFor(text: string): Effect[] {
  if (LAUGH_RE.test(text)) return [{ kind: 'expression', name: 'laughing', ttlMs: 2800 }];
  if (HAPPY_RE.test(text)) return [{ kind: 'expression', name: 'happy', ttlMs: 2800 }];
  return [];
}

export function interpretMessage(msg: unknown): Effect[] {
  if (!msg || typeof msg !== 'object') return [];
  const m = msg as Record<string, unknown>;

  switch (m.type) {
    case 'welcome': {
      const out: Effect[] = [];
      if (str(m.sessionId)) out.push({ kind: 'session', id: str(m.sessionId) });
      out.push({ kind: 'log', level: 'info', text: 'canal cognitivo estabelecido' });
      return out;
    }

    case 'thinking':
      return [
        { kind: 'streamReset' },
        { kind: 'signal', key: 'thinking', value: true },
        { kind: 'log', level: 'step', text: 'analisando entrada…' },
      ];

    case 'update':
    case 'router_status':
      // Etapas do pipeline/roteador = o Samuel está ANALISANDO (varredura + retículo no rosto).
      return str(m.message)
        ? [
            { kind: 'log', level: 'step', text: str(m.message) },
            { kind: 'expression', name: 'analyzing', ttlMs: 2600 },
          ]
        : [];

    case 'media_progress':
      // Gerando imagem/vídeo = IMAGINANDO.
      return [
        { kind: 'log', level: 'step', text: `mídia: ${str(m.message) || str(m.stage) || 'em progresso'}` },
        { kind: 'expression', name: 'imagining', ttlMs: 4000 },
      ];

    case 'stt_loading':
      return [{ kind: 'log', level: 'info', text: 'carregando Whisper…' }];

    case 'stt_listening':
      return [{ kind: 'signal', key: 'listening', value: true }];

    case 'stt_result': {
      const out: Effect[] = [{ kind: 'signal', key: 'listening', value: false }];
      if (m.success && str(m.text)) out.push({ kind: 'sttResult', text: str(m.text) });
      else out.push({ kind: 'log', level: 'warn', text: `STT: ${str(m.error) || 'nada reconhecido'}` });
      return out;
    }

    case 'stt_cancelled':
      return [{ kind: 'signal', key: 'listening', value: false }];

    case 'wakeword':
      // Wake word detectada no servidor: "ouvindo" por 8s (não há evento de fim).
      return [
        { kind: 'signal', key: 'listening', value: true, ttlMs: 8000 },
        { kind: 'log', level: 'info', text: 'wake word detectada' },
      ];

    case 'stream_token': {
      const tk = str(m.token);
      if (!tk) return [];
      return [{ kind: 'token', token: tk }, ...expressionFor(tk)];
    }

    case 'audio':
      // Chegada de áudio = a fala vai começar: o "pensando" acaba aqui (o motor de áudio assume "falando").
      // Isso evita o piscar para "idle" no vão entre o fim do LLM e o 1º chunk tocando.
      return str(m.data)
        ? [
            { kind: 'audio', data: str(m.data), mime: str(m.mime) || 'audio/wav' },
            { kind: 'signal', key: 'thinking', value: false },
          ]
        : [];

    case 'response': {
      // Sem streaming (caminho de ferramentas/cache) o texto SÓ vem aqui; com streaming, `message` é o texto
      // final completo e substitui o acumulado (fonte de verdade).
      const tools = Array.isArray(m.toolsUsed) ? m.toolsUsed.map(String) : [];
      const text = str(m.message);
      const out: Effect[] = [];
      if (text) out.push({ kind: 'reply', text }, ...expressionFor(text));
      if (tools.length) out.push({ kind: 'tools', tools });
      return out;
    }

    case 'navigate':
      // Comando de voz/chat ("voltar ao chat"): só rotas internas conhecidas, nunca uma URL vinda da rede.
      return m.to === '/' || m.to === '/holo.html' ? [{ kind: 'navigate', to: m.to }] : [];

    case 'tts_done':
      return []; // o motor de áudio drena a fila sozinho; "falando" cai quando o último chunk termina

    case 'done': {
      const out: Effect[] = [{ kind: 'signal', key: 'thinking', value: false }];
      if (m.cancelled) out.push({ kind: 'stopAudio' });
      return out;
    }

    case 'generation_cancelled':
      return [
        { kind: 'signal', key: 'thinking', value: false },
        { kind: 'stopAudio' },
        { kind: 'log', level: 'warn', text: 'geração cancelada' },
      ];

    case 'error':
      return [
        { kind: 'signal', key: 'thinking', value: false },
        { kind: 'signal', key: 'error', value: true, ttlMs: 2600 },
        { kind: 'log', level: 'error', text: str(m.message) || 'erro desconhecido' },
      ];

    case 'system_alert':
      return [{ kind: 'log', level: 'warn', text: str(m.message) || 'alerta do sistema' }];

    case 'voice_metrics':
      return [
        {
          kind: 'metrics',
          ttfaMs: typeof m.ttfaMs === 'number' ? m.ttfaMs : undefined,
          firstTokenMs: typeof m.firstTokenMs === 'number' ? m.firstTokenMs : undefined,
        },
      ];

    default:
      return [];
  }
}
