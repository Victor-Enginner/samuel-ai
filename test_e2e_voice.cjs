// Teste E2E do Samuel: WS -> pipeline -> LLM -> resposta (+ TTS)
const WebSocket = require('ws');

const URL = 'ws://localhost:5070/?sessionId=test-e2e-buffy';
const ws = new WebSocket(URL);

let tokens = 0;
let audioChunks = 0;
let finalText = '';
let voiceEvents = [];
const start = Date.now();
let firstTokenMs = null;
let firstAudioMs = null;
let done = false;

function finish(reason) {
  if (done) return;
  done = true;
  const total = ((Date.now() - start) / 1000).toFixed(1);
  console.log('\n===== RESULTADO E2E =====');
  console.log('Motivo do fim   :', reason);
  console.log('Tempo total     :', total + 's');
  console.log('1o token        :', firstTokenMs ? (firstTokenMs / 1000).toFixed(1) + 's' : 'N/A');
  console.log('1o audio TTS    :', firstAudioMs ? (firstAudioMs / 1000).toFixed(1) + 's' : 'N/A');
  console.log('Tokens recebidos:', tokens);
  console.log('Chunks de audio :', audioChunks);
  console.log('Eventos de voz  :', voiceEvents.join(', ') || 'nenhum');
  console.log('RESPOSTA:', finalText.trim().slice(0, 400) || '(nenhuma)');
  process.exit(0);
}

ws.on('open', () => {
  console.log('[E2E] Conectado. Enviando mensagem de teste em 2s...');
  setTimeout(() => {
    ws.send(JSON.stringify({ type: 'chat', message: 'oi Samuel, tudo bem? responda em uma frase curta.', voice: 'faber', sessionId: 'test-e2e-buffy' }));
    console.log('[E2E] Mensagem enviada: "oi Samuel, tudo bem?"');
  }, 2000);
});

ws.on('message', (raw) => {
  let d;
  try { d = JSON.parse(raw.toString()); } catch { return; }
  switch (d.type) {
    case 'welcome':
      console.log('[E2E] welcome:', d.message);
      break;
    case 'stream_token':
      tokens++;
      if (firstTokenMs === null) firstTokenMs = Date.now() - start;
      if (typeof d.token === 'string') finalText += d.token;
      break;
    case 'audio':
      audioChunks++;
      if (firstAudioMs === null) firstAudioMs = Date.now() - start;
      break;
    case 'stt_listening':
    case 'stt_loading':
    case 'voice_change':
    case 'reminder':
      voiceEvents.push(d.type);
      break;
    case 'error':
      console.log('[E2E] ERRO:', d.message);
      finish('erro');
      break;
    case 'generation_cancelled':
      finish('cancelado');
      break;
    default:
      console.log('[E2E] evento:', d.type, JSON.stringify(d).slice(0, 160));
      break;
  }
});

ws.on('error', (e) => { console.log('[E2E] WS ERROR:', e.message); finish('erro-ws'); });
ws.on('close', (code) => { console.log('[E2E] WS fechou, code=', code); finish('fechou'); });

// Timeout geral: 120s
setTimeout(() => finish('timeout-120s'), 120000);
