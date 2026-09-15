import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createUsageLedger,
  estimateTokens,
  normalizeTokenUsage,
} from '../src/llm/telemetry.js';

test('estima tokens sem guardar o conteúdo e prefere usage real', () => {
  assert.equal(estimateTokens('12345678'), 2);
  assert.deepEqual(
    normalizeTokenUsage({ prompt_tokens: 12, completion_tokens: 4 }, { inputFallback: 99, outputFallback: 99 }),
    { inputTokens: 12, outputTokens: 4, estimated: false },
  );
  assert.deepEqual(
    normalizeTokenUsage(null, { inputFallback: 8, outputFallback: 3 }),
    { inputTokens: 8, outputTokens: 3, estimated: true },
  );
});

test('agrega tentativas, respostas, falhas, tokens e custo por período e serviço', () => {
  let clock = new Date('2026-07-17T12:00:00-03:00').getTime();
  const env = {
    LLM_PROVIDER_RATES_USD_JSON: JSON.stringify({ mistral: { input: 1, output: 2 } }),
  };
  const ledger = createUsageLedger({ env, now: () => clock });
  ledger.record({ provider: 'mistral', profile: 'tools', success: true, latencyMs: 500, inputTokens: 1000, outputTokens: 1000, estimated: false });
  ledger.record({ provider: 'mistral', profile: 'tools', success: false, errorType: 'timeout' });
  ledger.record({ provider: 'groq', profile: 'fast', success: true, latencyMs: 250, inputTokens: 100, outputTokens: 20, estimated: true });
  ledger.record({ provider: 'or_auto_free', profile: 'fast', success: true, latencyMs: 900, inputTokens: 200, outputTokens: 50, estimated: true });

  const snapshot = ledger.snapshot();
  assert.equal(snapshot.today.calls, 4);
  assert.equal(snapshot.today.responses, 3);
  assert.equal(snapshot.today.failures, 1);
  assert.equal(snapshot.today.totalTokens, 2370);
  assert.equal(snapshot.today.costUsd, 0.003);
  assert.equal(snapshot.today.pricedResponses, 2, 'Mistral configurado e OpenRouter free têm custo conhecido');
  assert.equal(snapshot.today.unpricedResponses, 1, 'Groq sem tarifa fica explicitamente sem preço');
  assert.equal(snapshot.budget.coverageComplete, false);
  assert.equal(snapshot.today.providers.find(p => p.provider === 'mistral').avgLatencyMs, 500);
});

test('alerta uma vez aos 80% e outra ao atingir 100% do orçamento', () => {
  const now = new Date('2026-07-17T12:00:00-03:00').getTime();
  const env = {
    LLM_PROVIDER_RATES_USD_JSON: JSON.stringify({ mistral: { input: 1, output: 2 } }),
    LLM_DAILY_BUDGET_USD: '0.0035',
    LLM_MONTHLY_BUDGET_USD: '0',
  };
  const ledger = createUsageLedger({ env, now: () => now });
  const first = ledger.record({ provider: 'mistral', success: true, inputTokens: 1000, outputTokens: 1000 });
  assert.deepEqual(first.alerts.map(a => a.threshold), [80]);
  const duplicate = ledger.record({ provider: 'or_auto_free', success: true, inputTokens: 10, outputTokens: 10 });
  assert.equal(duplicate.alerts.length, 0);
  const exceeded = ledger.record({ provider: 'mistral', success: true, inputTokens: 500, outputTokens: 500 });
  assert.deepEqual(exceeded.alerts.map(a => a.threshold), [100]);
  assert.equal(ledger.snapshot().budget.daily.status, 'exceeded');
});

test('persiste somente agregados e remove dias fora da retenção', () => {
  let clock = new Date('2026-04-01T12:00:00-03:00').getTime();
  const ledger = createUsageLedger({ now: () => clock, env: {} });
  ledger.record({ provider: 'ollama', success: true, inputTokens: 10, outputTokens: 5, local: true });
  clock = new Date('2026-07-17T12:00:00-03:00').getTime();
  ledger.record({ provider: 'ollama', success: true, inputTokens: 20, outputTokens: 10, local: true });
  const persisted = ledger.toJSON();
  assert.deepEqual(Object.keys(persisted.days), ['2026-07-17']);
  assert.equal(JSON.stringify(persisted).includes('prompt'), false);

  const restored = createUsageLedger({ now: () => clock, env: {}, initialState: persisted });
  assert.equal(restored.snapshot().today.totalTokens, 30);
  assert.equal(restored.snapshot().today.costUsd, 0);
});
