/**
 * Sprint 24 — provedores gratuitos: cota, catálogo vivo (com fetch simulado), cadeias do roteador, TokenRouter sem saldo.
 * node --env-file=.env --test --test-force-exit tests/sprint24_free_models.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { criarCota, atualizarCatalogo, OR_FREE, NVIDIA, TOKENROUTER, limitesPadrao, estimativaDeCapacidade, grupoDeProvider } from '../src/llm/freeModels.js';
import { getChainForProfile, listProviders } from '../src/llm/router.js';

test('cota: limite por minuto e por dia, rolagem de dia, estado', () => {
  let t = new Date(2026, 8, 20, 10, 0, 0).getTime();
  const c = criarCota({ limites: () => ({ g: { rpm: 3, rpd: 5 } }), agora: () => t });
  for (let i = 0; i < 3; i++) { assert.equal(c.podeUsar('g'), true); c.registrar('g'); }
  assert.equal(c.podeUsar('g'), false, 'estourou 3 por minuto');
  t += 61_000;
  assert.equal(c.podeUsar('g'), true, 'janela de 1 min andou');
  c.registrar('g'); c.registrar('g');
  t += 61_000;
  assert.equal(c.podeUsar('g'), false, 'estourou 5 no dia');
  assert.equal(c.estado().g.restante_hoje, 0);
  t += 24 * 3600_000;
  assert.equal(c.podeUsar('g'), true, 'novo dia zera');
  assert.equal(c.podeUsar('grupo-sem-limite'), true);
});

test('limites: OpenRouter free = 50/dia por padrão, ajustável para 1000; NVIDIA 40 RPM', () => {
  assert.equal(limitesPadrao({}).openrouter_free.rpd, 50);
  assert.equal(limitesPadrao({ OPENROUTER_FREE_RPD: '1000' }).openrouter_free.rpd, 1000);
  assert.equal(limitesPadrao({}).nvidia.rpm, 40);
  assert.equal(grupoDeProvider('or_auto_free'), 'openrouter_free');
  assert.equal(grupoDeProvider('nv_kimi_k3'), 'nvidia');
  assert.equal(grupoDeProvider('groq'), null);
  assert.ok(estimativaDeCapacidade({}).nvidia.milhoes_tokens_dia >= 1);
});

test('catálogo: detecta modelo configurado que morreu, novos e gratuitos do TokenRouter (fetch simulado)', async () => {
  const vivos = Object.values(OR_FREE).slice(1).map((v) => v.model); // o 1º "morreu"
  const fake = async (url) => {
    const ok = (o) => ({ ok: true, json: async () => o });
    if (url.includes('openrouter.ai')) return ok({ data: [...vivos.map((id) => ({ id, context_length: 1, pricing: { prompt: '0', completion: '0' }, architecture: { output_modalities: ['text'] } })), { id: 'novo/modelo:free', pricing: { prompt: '0', completion: '0' } }, { id: 'pago/x', pricing: { prompt: '0.1', completion: '0.1' } }] });
    if (url.includes('integrate.api.nvidia.com')) return ok({ data: Object.values(NVIDIA).map((v) => ({ id: v.model })) });
    if (url.includes('/api/pricing')) return ok({ data: [{ model_name: 'a/free', quota_type: 0, model_ratio: 0, tags: 'Text' }, { model_name: 'b/pago', quota_type: 0, model_ratio: 1.5, completion_ratio: 5, tags: 'Text' }, { model_name: TOKENROUTER.tokenrouter_free.model, quota_type: 0, model_ratio: 0, tags: 'Text' }] });
    throw new Error('url inesperada ' + url);
  };
  const r = await atualizarCatalogo({ fetchImpl: fake, env: {}, salvarEm: null });
  assert.equal(r.erros.length, 0, r.erros.join(';'));
  assert.equal(r.openrouter.configurados_mortos.length, 1);
  assert.deepEqual(r.openrouter.novos_nao_usados, ['novo/modelo:free']);
  assert.equal(r.openrouter.gratuitos.length, vivos.length + 1, 'modelo pago não entra nos gratuitos');
  assert.equal(r.nvidia.configurados_mortos.length, 0);
  assert.deepEqual(r.tokenrouter.gratis.sort(), ['a/free', TOKENROUTER.tokenrouter_free.model].sort());
  assert.equal(r.tokenrouter.mais_baratos_texto[0].model, 'b/pago');
  assert.equal(r.tokenrouter.mais_baratos_texto[0].usd_por_milhao_entrada, 3);
  assert.equal(r.tokenrouter.mais_baratos_texto[0].usd_por_milhao_saida, 15);
});

test('roteador: sem NVIDIA_API_KEY os nv_* ficam fora; com chave entram nas cadeias certas; mortos não existem mais', () => {
  const antes = { nv: process.env.NVIDIA_API_KEY, pago: process.env.TOKENROUTER_ALLOW_PAID };
  try {
    delete process.env.NVIDIA_API_KEY; delete process.env.TOKENROUTER_ALLOW_PAID;
    const nomes = (p) => getChainForProfile(p, { forceLocal: false }).map((x) => x.name);
    assert.ok(!nomes('reasoning').some((n) => n.startsWith('nv_')), 'sem chave não deve haver nv_');
    assert.ok(!nomes('reasoning').includes('tokenrouter_kimi_k3'), 'Kimi (pago) exige opt-in');
    process.env.NVIDIA_API_KEY = 'nvapi-teste-nao-real';
    assert.ok(nomes('reasoning').includes('nv_nemotron_ultra') && nomes('reasoning').includes('nv_nemotron_super'));
    assert.ok(!nomes('reasoning').includes('nv_kimi_k3'), 'modelos lentos (>10 s) ficam fora do chat');
    assert.ok(nomes('tools').includes('nv_nemotron_super'));
    assert.ok(nomes('vision').includes('nv_vision'));
    assert.ok(nomes('code').includes('nv_nemotron_super'));
    assert.ok(!Object.keys(NVIDIA).includes('nv_mistral_large'), 'Mistral Large não existe na conta (404)');
    for (const [n, v] of Object.entries(NVIDIA)) if (v.lento) for (const p of ['fast', 'tools', 'complex', 'reasoning', 'code', 'vision']) assert.ok(!nomes(p).includes(n), `${n} é lento e não pode estar em ${p}`);
    // a NVIDIA vem ANTES do OpenRouter free (cota própria vs. 50/dia)
    const r = nomes('reasoning');
    assert.ok(r.indexOf('nv_nemotron_ultra') < r.indexOf('or_nemotron_ultra'));
    const todos = listProviders().map((p) => p.name);
    for (const morto of ['or_deepseek_r1', 'or_qwen3_235b', 'or_llama33_70b', 'or_phi4', 'or_moonlight', 'or_tulu_405b']) assert.ok(!todos.includes(morto), morto);
    process.env.TOKENROUTER_ALLOW_PAID = '1';
    // com opt-in o pago aparece (a menos que o processo já tenha visto "sem saldo")
    assert.ok(nomes('reasoning').includes('tokenrouter_kimi_k3') || listProviders().find((p) => p.name === 'tokenrouter_kimi_k3') !== undefined);
  } finally {
    antes.nv === undefined ? delete process.env.NVIDIA_API_KEY : (process.env.NVIDIA_API_KEY = antes.nv);
    antes.pago === undefined ? delete process.env.TOKENROUTER_ALLOW_PAID : (process.env.TOKENROUTER_ALLOW_PAID = antes.pago);
  }
});

test('todo modelo configurado tem ID no formato provedor/modelo e nenhum nome duplicado entre tabelas', () => {
  const todos = [...Object.entries(OR_FREE), ...Object.entries(NVIDIA), ...Object.entries(TOKENROUTER)];
  assert.equal(new Set(todos.map(([n]) => n)).size, todos.length, 'nomes de provider duplicados');
  for (const [n, v] of todos) assert.match(v.model, /^[\w.-]+\/[\w.:-]+$/, n);
  assert.ok(Object.values(OR_FREE).filter((v) => v.model !== 'openrouter/free').every((v) => v.model.endsWith(':free')), 'OpenRouter: só :free');
});

// ── TPM (tokens por minuto): o gargalo real do Groq (8000/min por modelo) ──────────────────────────────
import { criarTpm, estimarTokens } from '../src/llm/freeModels.js';

test('TPM: saturado só depois de gastar; pedido gigante sozinho não bloqueia; janela de 1 min anda', () => {
  let t = 1_000_000;
  const w = criarTpm({ limites: () => ({ groq: 8000 }), agora: () => t });
  assert.equal(w.saturado('groq', 7500), false, 'nada gasto ainda: não há o que esperar');
  w.registrar('groq', 4000);
  assert.equal(w.saturado('groq', 2000), false, '4000+2000 < 7200');
  assert.equal(w.saturado('groq', 3500), true, '4000+3500 > 7200 → outro provedor primeiro');
  assert.equal(w.saturado('cerebras', 99999), false, 'provedor sem limite conhecido nunca é saturado');
  t += 61_000;
  assert.equal(w.saturado('groq', 3500), false, 'passou 1 min: volta a caber');
  assert.equal(w.estado().groq.usados_ultimo_minuto, 0);
});

test('TPM: estimador cresce com ferramentas e o max_tokens pesa pouco (Groq desconta ~7%, medido)', () => {
  const msgs = [{ role: 'user', content: 'a'.repeat(3600) }];
  const base = estimarTokens({ messages: msgs, maxTokens: 4096 });
  const comTools = estimarTokens({ messages: msgs, tools: [{ name: 'x', description: 'd'.repeat(3600), parameters: {} }], maxTokens: 4096 });
  assert.ok(comTools > base + 900, `${comTools} vs ${base}`);
  assert.ok(base < 1000 + 700 + 50, 'max_tokens=4096 conta no máximo 700');
});

test('roteador: chamadas "nano" saem do Groq (NVIDIA primeiro) e NVIDIA vem antes de Mistral/Gemini no chat', () => {
  const antes = process.env.NVIDIA_API_KEY;
  process.env.NVIDIA_API_KEY = 'nvapi-teste-nao-real';
  try {
    const nomes = (p) => getChainForProfile(p).map((x) => x.name);
    const nano = nomes('nano');
    assert.ok(nano.indexOf('nv_gptoss20') !== -1 && (nano.indexOf('groq') === -1 || nano.indexOf('nv_gptoss20') < nano.indexOf('groq')), nano.join('>'));
    for (const perfil of ['fast', 'tools', 'complex', 'reasoning', 'code']) {
      const c = nomes(perfil);
      const iNv = c.findIndex((n) => n.startsWith('nv_'));
      for (const lento of ['mistral', 'gemini']) if (c.includes(lento)) assert.ok(iNv !== -1 && iNv < c.indexOf(lento), `${perfil}: ${lento} não pode vir antes da NVIDIA (${c.join('>')})`);
    }
  } finally { antes === undefined ? delete process.env.NVIDIA_API_KEY : (process.env.NVIDIA_API_KEY = antes); }
});
