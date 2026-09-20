// Testa a parte pura: máquina de estados + tradução do protocolo WS. Node 24 executa .ts direto (erasable syntax).
import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveState, NO_SIGNALS } from '../src/state/deriveState.ts';
import { interpretMessage } from '../src/net/protocol.ts';

const sig = (o) => ({ ...NO_SIGNALS, ...o });

test('deriveState: prioridade error > speaking > thinking > listening > idle', () => {
  assert.equal(deriveState(sig({})), 'idle');
  assert.equal(deriveState(sig({ listening: true })), 'listening');
  assert.equal(deriveState(sig({ listening: true, thinking: true })), 'thinking');
  assert.equal(deriveState(sig({ thinking: true, speaking: true })), 'speaking');
  assert.equal(deriveState(sig({ speaking: true, error: true })), 'error');
});

test('thinking → liga sinal thinking e zera o stream anterior', () => {
  const fx = interpretMessage({ type: 'thinking' });
  assert.ok(fx.some((e) => e.kind === 'signal' && e.key === 'thinking' && e.value === true));
  assert.ok(fx.some((e) => e.kind === 'streamReset'));
});

test('audio → enfileira e encerra "thinking" (sem piscar idle)', () => {
  const fx = interpretMessage({ type: 'audio', data: 'AAAA', mime: 'audio/wav', ttsChunk: true, seq: 0 });
  assert.deepEqual(fx[0], { kind: 'audio', data: 'AAAA', mime: 'audio/wav' });
  assert.ok(fx.some((e) => e.kind === 'signal' && e.key === 'thinking' && e.value === false));
});

test('audio sem payload é ignorado', () => {
  assert.deepEqual(interpretMessage({ type: 'audio' }), []);
});

test('error → sinal error com TTL + log; desliga thinking', () => {
  const fx = interpretMessage({ type: 'error', message: 'Erro interno.' });
  const err = fx.find((e) => e.kind === 'signal' && e.key === 'error');
  assert.equal(err.value, true);
  assert.ok(err.ttlMs > 0, 'erro precisa expirar sozinho');
  assert.ok(fx.some((e) => e.kind === 'log' && e.level === 'error' && e.text === 'Erro interno.'));
});

test('done cancelado (barge-in) para o áudio; done normal não', () => {
  assert.ok(interpretMessage({ type: 'done', cancelled: true }).some((e) => e.kind === 'stopAudio'));
  assert.ok(!interpretMessage({ type: 'done' }).some((e) => e.kind === 'stopAudio'));
});

test('wakeword → listening com TTL', () => {
  const e = interpretMessage({ type: 'wakeword' }).find((x) => x.kind === 'signal');
  assert.equal(e.key, 'listening');
  assert.ok(e.ttlMs > 0);
});

test('stt_result com texto → sttResult; vazio → aviso', () => {
  assert.ok(interpretMessage({ type: 'stt_result', success: true, text: 'oi' }).some((e) => e.kind === 'sttResult' && e.text === 'oi'));
  assert.ok(interpretMessage({ type: 'stt_result', success: false, error: 'x' }).some((e) => e.kind === 'log' && e.level === 'warn'));
});

test('mensagens desconhecidas/inválidas não quebram', () => {
  assert.deepEqual(interpretMessage({ type: 'algo_novo' }), []);
  assert.deepEqual(interpretMessage(null), []);
  assert.deepEqual(interpretMessage('texto'), []);
});

// ── expressões faciais ──────────────────────────────────────────────────────
import { deriveExpression } from '../src/state/deriveExpression.ts';

test('deriveExpression: base por estado; override vale; erro sempre vence', () => {
  assert.equal(deriveExpression('idle', null), 'neutral');
  assert.equal(deriveExpression('thinking', null), 'thinking');
  assert.equal(deriveExpression('speaking', 'laughing'), 'laughing');
  assert.equal(deriveExpression('error', 'happy'), 'error');
});

test('etapas do pipeline → analisando; mídia → imaginando (com TTL)', () => {
  const a = interpretMessage({ type: 'update', message: 'rota: fast' }).find((e) => e.kind === 'expression');
  assert.equal(a.name, 'analyzing');
  assert.ok(a.ttlMs > 0);
  const i = interpretMessage({ type: 'media_progress', message: 'gerando' }).find((e) => e.kind === 'expression');
  assert.equal(i.name, 'imagining');
});

test('tokens com risada/emoji → rindo/feliz; texto neutro não muda o rosto', () => {
  const ex = (token) => interpretMessage({ type: 'stream_token', token }).find((e) => e.kind === 'expression');
  assert.equal(ex('hahaha, boa!').name, 'laughing');
  assert.equal(ex('kkkk').name, 'laughing');
  assert.equal(ex('😂').name, 'laughing');
  assert.equal(ex('ótimo 😊').name, 'happy');
  assert.equal(ex('a temperatura é 22 graus'), undefined);
});

test('response: texto final vira reply (caminho sem streaming) e dispara expressão', () => {
  const fx = interpretMessage({ type: 'response', message: 'Oi! kkkk boa', toolsUsed: ['x'] });
  assert.deepEqual(fx.find((e) => e.kind === 'reply'), { kind: 'reply', text: 'Oi! kkkk boa' });
  assert.equal(fx.find((e) => e.kind === 'expression').name, 'laughing');
  assert.deepEqual(fx.find((e) => e.kind === 'tools').tools, ['x']);
});

test('response vazio não gera reply', () => {
  assert.equal(interpretMessage({ type: 'response', message: '' }).some((e) => e.kind === 'reply'), false);
});

// ── navegação entre telas ───────────────────────────────────────────────────
test('navigate: só rotas internas conhecidas viram efeito (nunca URL externa)', () => {
  assert.deepEqual(interpretMessage({ type: 'navigate', to: '/' }), [{ kind: 'navigate', to: '/' }]);
  assert.deepEqual(interpretMessage({ type: 'navigate', to: '/holo.html' }), [{ kind: 'navigate', to: '/holo.html' }]);
  for (const to of ['https://evil.example/x', '//evil.example', '/api/settings', 'javascript:alert(1)', '', undefined]) {
    assert.deepEqual(interpretMessage({ type: 'navigate', to }), [], String(to));
  }
});
