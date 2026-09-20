/**
 * Sprint 22 — esforço de raciocínio por perfil (gpt-oss no Groq). Números medidos com a mesma pergunta técnica:
 *   low 5 · medium 68 · high 401 tokens de raciocínio (1,0 s / 1,0 s / 1,5 s).
 * node --env-file=.env --test --test-force-exit tests/sprint22_reasoning.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { _reasoningEffortFor, _effortField, callLLM } from '../src/llm/router.js';

const withEnv = (vars, fn) => {
  const old = {};
  for (const k of Object.keys(vars)) { old[k] = process.env[k]; if (vars[k] === undefined) delete process.env[k]; else process.env[k] = vars[k]; }
  try { return fn(); } finally { for (const k of Object.keys(old)) { if (old[k] === undefined) delete process.env[k]; else process.env[k] = old[k]; } }
};

test('esforço: perfis PROFUNDOS pensam em "high"; os demais ficam no padrão do modelo', () => {
  withEnv({ LLM_REASONING_EFFORT: undefined, LLM_REASONING_EFFORT_DEEP: undefined }, () => {
    assert.equal(_reasoningEffortFor('complex'), 'high');
    assert.equal(_reasoningEffortFor('reasoning'), 'high');
    for (const p of ['tools', 'fast', 'simple', 'code', 'vision', 'fallback']) assert.equal(_reasoningEffortFor(p), undefined, p);
  });
});

test('esforço: botões do .env (global, profundo, off, valor inválido)', () => {
  withEnv({ LLM_REASONING_EFFORT: 'low' }, () => { assert.equal(_reasoningEffortFor('tools'), 'low'); assert.equal(_reasoningEffortFor('complex'), 'low'); });
  withEnv({ LLM_REASONING_EFFORT: 'off' }, () => assert.equal(_reasoningEffortFor('complex'), undefined));
  withEnv({ LLM_REASONING_EFFORT: undefined, LLM_REASONING_EFFORT_DEEP: 'medium' }, () => assert.equal(_reasoningEffortFor('reasoning'), 'medium'));
  withEnv({ LLM_REASONING_EFFORT: undefined, LLM_REASONING_EFFORT_DEEP: 'gigante' }, () => assert.equal(_reasoningEffortFor('complex'), 'high'));
  withEnv({ LLM_REASONING_EFFORT: 'gigante', LLM_REASONING_EFFORT_DEEP: undefined }, () => assert.equal(_reasoningEffortFor('tools'), undefined)); // inválido não vaza p/ perfil raso
});

test('campo só vai para modelos gpt-oss (os outros rejeitariam o parâmetro desconhecido)', () => {
  assert.deepEqual(_effortField('openai/gpt-oss-120b', 'high'), { reasoning_effort: 'high' });
  assert.deepEqual(_effortField('openai/gpt-oss-20b', 'low'), { reasoning_effort: 'low' });
  assert.deepEqual(_effortField('llama-3.3-70b-versatile', 'high'), {});
  assert.deepEqual(_effortField('deepseek/deepseek-r1:free', 'high'), {});
  assert.deepEqual(_effortField('openai/gpt-oss-120b', undefined), {});
});

test('CORPO REAL da requisição (fetch simulado): complex leva reasoning_effort=high; tools não leva', async () => {
  const realFetch = globalThis.fetch;
  const seen = [];
  globalThis.fetch = async (url, init) => {
    let body = {};
    try { body = JSON.parse(init?.body || '{}'); } catch { /* */ }
    seen.push({ url: String(url), model: body.model, effort: body.reasoning_effort, stream: !!body.stream });
    return new Response(JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }], usage: { prompt_tokens: 5, completion_tokens: 2, total_tokens: 7 } }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  try {
    withEnv({ LLM_REASONING_EFFORT: undefined, LLM_REASONING_EFFORT_DEEP: undefined }, () => {});
    await callLLM({ messages: [{ role: 'user', content: 'teste' }], maxTokens: 50, hints: { profile: 'complex' } });
    const complex = seen.splice(0);
    await callLLM({ messages: [{ role: 'user', content: 'teste' }], maxTokens: 50, hints: { profile: 'tools' } });
    const tools = seen.splice(0);

    assert.ok(complex.length > 0 && tools.length > 0, `sem requisições capturadas (complex=${complex.length}, tools=${tools.length})`);
    for (const r of complex) {
      if (/gpt-oss/i.test(r.model)) assert.equal(r.effort, 'high', `complex/${r.model}`);
      else assert.equal(r.effort, undefined, `modelo não-gpt-oss recebeu o campo: ${r.model}`);
    }
    for (const r of tools) assert.equal(r.effort, undefined, `tools/${r.model} não deveria levar esforço`);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('fiação: o streaming também aplica o esforço por perfil e a voz tem teto que comporta o raciocínio', () => {
  const router = readFileSync(new URL('../src/llm/router.js', import.meta.url), 'utf8');
  assert.match(router, /llmArgs\.reasoningEffort \?\?= _reasoningEffortFor\(profileLabel\);[\s\S]{0,200}_routingDeadline/); // streaming
  assert.match(router, /_runWithFallback\(chain, llmArgs, profileLabel, hints = \{\}\) \{\s*llmArgs\.reasoningEffort \?\?=/); // não-streaming
  assert.match(router, /stream: true, \.\.\._effortField\(model, reasoningEffort\)/);
  const plan = readFileSync(new URL('../src/pipeline/planGeneration.js', import.meta.url), 'utf8');
  assert.match(plan, /inputSource === 'voice' \? 1600 : 4096/);
});
