import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyProviderError,
  cooldownForFailure,
  envInteger,
  isLocalProvider,
  routingMode,
  runProviderChain,
} from '../src/llm/resilience.js';

const provider = name => ({ name });

test('modos cloud e local são explícitos e forceLocal tem prioridade', () => {
  assert.equal(routingMode({ ROUTING_MODE: 'cloud' }), 'cloud');
  assert.equal(routingMode({ ROUTING_MODE: 'local' }), 'local');
  assert.equal(routingMode({ ROUTING_MODE: 'cloud' }, true), 'local');
  assert.equal(routingMode({ OLLAMA_FIRST: 'true' }), 'local');
  assert.equal(routingMode({}), 'hybrid');
  assert.equal(isLocalProvider('ollama_tools'), true);
  assert.equal(isLocalProvider('odysseus'), true);
  assert.equal(isLocalProvider('groq'), false);
});

test('variáveis numéricas inválidas usam fallback e respeitam limites', () => {
  assert.equal(envInteger('TIMEOUT', 10, { env: { TIMEOUT: 'abc' } }), 10);
  assert.equal(envInteger('TIMEOUT', 10, { env: { TIMEOUT: '2' }, min: 5 }), 5);
  assert.equal(envInteger('TIMEOUT', 10, { env: { TIMEOUT: '999' }, max: 50 }), 50);
});

test('timeout do primeiro provider aciona fallback sem ultrapassar o orçamento', async () => {
  const attempts = [];
  const failures = [];
  const result = await runProviderChain({
    providers: [provider('lento'), provider('rapido')],
    deadlineMs: 200,
    timeoutFor: p => p.name === 'lento' ? 25 : 100,
    onAttempt: p => attempts.push(p.name),
    onFailure: (p, error) => failures.push([p.name, error.code]),
    invoke: (p, { signal }) => p.name === 'lento'
      ? new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }))
      : Promise.resolve('ok'),
  });
  assert.equal(result, 'ok');
  assert.deepEqual(attempts, ['lento', 'rapido']);
  assert.deepEqual(failures, [['lento', 'PROVIDER_TIMEOUT']]);
});

test('prazo total impede uma cadeia sequencial de travar por minutos', async () => {
  await assert.rejects(
    runProviderChain({
      providers: [provider('a'), provider('b')],
      deadlineMs: 25,
      timeoutFor: () => 500,
      invoke: (_p, { signal }) => new Promise((resolve, reject) =>
        signal.addEventListener('abort', () => reject(signal.reason), { once: true })),
    }),
    error => error.code === 'ROUTING_DEADLINE',
  );
});

test('cancelamento externo interrompe a tentativa ativa e não cai em outro provider', async () => {
  const controller = new AbortController();
  const attempts = [];
  setTimeout(() => controller.abort('usuario'), 15);
  await assert.rejects(
    runProviderChain({
      providers: [provider('ativo'), provider('nao_deve_rodar')],
      signal: controller.signal,
      deadlineMs: 500,
      timeoutFor: () => 400,
      onAttempt: p => attempts.push(p.name),
      invoke: (_p, { signal }) => new Promise((resolve, reject) =>
        signal.addEventListener('abort', () => reject(signal.reason), { once: true })),
    }),
    error => error.name === 'AbortError' && error.code === 'ABORT_ERR',
  );
  assert.deepEqual(attempts, ['ativo']);
});

test('circuit breaker classifica falhas e aplica backoff crescente', () => {
  const quota = Object.assign(new Error('HTTP 429: quota exceeded'), { status: 429, retryAfter: 90_000 });
  assert.equal(classifyProviderError(quota), 'rate_limit');
  assert.equal(cooldownForFailure(quota, 1), 90_000);
  assert.equal(classifyProviderError(new Error('fetch failed: ECONNREFUSED')), 'unavailable');
  assert.equal(cooldownForFailure(new Error('fetch failed'), 3), 20_000);
  const toolGeneration = Object.assign(new Error('HTTP 400: failed to call a function'), { status: 400 });
  assert.equal(classifyProviderError(toolGeneration), 'unknown');
  assert.equal(cooldownForFailure(toolGeneration, 1), 10_000);
  assert.equal(cooldownForFailure(Object.assign(new Error('cancelado'), { name: 'AbortError' }), 1), 0);
});
