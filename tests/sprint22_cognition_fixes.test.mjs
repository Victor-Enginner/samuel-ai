/**
 * Sprint 22 — correções de "cognição" achadas no teste de voz real (2026-09-20).
 * Rode com:  node --env-file=.env --test --test-force-exit tests/sprint22_cognition_fixes.test.mjs
 *   (--test-force-exit: loadTools() importa as 78 tools, algumas deixam timers abertos)
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtempSync } from 'node:fs';
import { SEARCH_VERB, isPlausibleSearch } from '../src/pipeline/searchGuard.js';
import { createToolLeakGuard, stripToolLeak } from '../src/tts/toolLeakGuard.js';
import { sanitizeToolParameters } from '../src/llm/toolSchema.js';
import { loadTools } from '../src/tools/loader.js';

const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();

// ── 1) atalho de busca ──────────────────────────────────────────────────────────
test('busca: frase REAL do log ("uma pesquisa para mim aí no YouTube") NÃO vira busca por "para mim ai"', () => {
  const msg = norm('nesse momento eu gostaria que você fizesse uma pesquisa para mim aí no YouTube');
  assert.equal(isPlausibleSearch({ msg, verb: 'pesquisa', query: 'para mim ai' }), false);
});

test('busca: conversa com "pesquisas" (substantivo plural) nem casa o verbo', () => {
  const msg = norm('Ah então Samuel nesse momento eu tô fazendo algumas pesquisas Eu também estou fazendo algumas mudanças aqui em você mesmo');
  assert.equal(SEARCH_VERB.test(msg), false);
  // e, mesmo que casasse, a frase longa/1ª pessoa seria recusada:
  const q = 'eu tambem estou fazendo algumas mudancas aqui em voce mesmo e eu ainda nao tive um contato assim muito complexo';
  assert.equal(isPlausibleSearch({ msg, verb: 'pesquisa', query: q }), false);
});

test('busca: comandos legítimos continuam passando', () => {
  const ok = (msg, verb, query) => assert.equal(isPlausibleSearch({ msg: norm(msg), verb, query: norm(query) }), true, msg);
  ok('pesquisa gatos fofos no youtube', 'pesquisa', 'gatos fofos');
  ok('pesquise receita de bolo de cenoura', 'pesquise', 'receita de bolo de cenoura');
  ok('pesquisa por lofi hip hop no youtube', 'pesquisa', 'lofi hip hop');
  ok('busca sobre buracos negros no google', 'busca', 'buracos negros');
});

test('busca: "procura/busca" SEM dizer onde (google/youtube…) não é web', () => {
  assert.equal(isPlausibleSearch({ msg: norm('procura meu celular'), verb: 'procura', query: 'meu celular' }), false);
  assert.equal(isPlausibleSearch({ msg: norm('busca o arquivo de notas'), verb: 'busca', query: 'o arquivo de notas' }), false);
});

test('busca: verbos no passado/gerúndio/plural não são pedido', () => {
  for (const m of ['eu pesquisei isso ontem', 'estou pesquisando sobre robos', 'fiz varias pesquisas']) assert.equal(SEARCH_VERB.test(norm(m)), false, m);
});

// ── 2) vazamento de "tool_call" ─────────────────────────────────────────────────
test('leak: marcador PARTIDO em vários tokens é detectado e nada dele sai', () => {
  const g = createToolLeakGuard();
  let out = '';
  for (const t of ['Claro, ', 'vou fazer isso. ', '<tool', '_call>', '{"name": "canal_dark', '_criar_pacote_video"}']) out += g.push(t);
  out += g.flush();
  assert.ok(g.leaked);
  assert.ok(!/tool_call|canal_dark|\{"name"/i.test(out), `vazou: ${out}`);
  assert.ok(out.includes('Claro, vou fazer isso.'), `perdeu o texto bom: ${out}`);
});

test('leak: o caso REAL ("tool_call function canaldark…") não chega à fala', () => {
  const g = createToolLeakGuard();
  const out = ['tool', '_call', ' function', ' canal_dark_criar_pacote_video'].map((t) => g.push(t)).join('') + g.flush();
  assert.equal(out.trim(), '');
  assert.ok(g.leaked);
});

test('leak: texto normal passa INTEIRO (a cauda retida é liberada no flush)', () => {
  const g = createToolLeakGuard();
  const frase = 'Um holograma é uma imagem tridimensional criada por luz.';
  let out = '';
  for (let i = 0; i < frase.length; i += 3) out += g.push(frase.slice(i, i + 3));
  out += g.flush();
  assert.equal(out, frase);
  assert.equal(g.leaked, false);
});

test('leak: stripToolLeak limpa mensagem completa', () => {
  assert.equal(stripToolLeak('Ok! <tool_call>{"name":"x"}</tool_call>'), 'Ok!');
  assert.equal(stripToolLeak('sem problema algum'), 'sem problema algum');
});

// ── 3) schema das ferramentas ───────────────────────────────────────────────────
function badRequired(node, where, bad) {
  if (Array.isArray(node)) return node.forEach((n, i) => badRequired(n, `${where}[${i}]`, bad));
  if (!node || typeof node !== 'object') return;
  if ('required' in node) {
    if (!Array.isArray(node.required)) bad.push(`${where}.required não é array`);
    else if (node.properties) for (const r of node.required) if (!(r in node.properties)) bad.push(`${where}.required cita "${r}" que não existe`);
  }
  for (const [k, v] of Object.entries(node)) if (k !== 'required') badRequired(v, `${where}.${k}`, bad);
}

test('schema: `required: true` na propriedade vira `required: [..]` no pai (o erro do anydoc)', () => {
  const s = sanitizeToolParameters({ type: 'object', properties: { action: { type: 'string', required: true, enum: ['a'] }, x: { type: 'string' } } });
  assert.deepEqual(s.required, ['action']);
  assert.equal(s.properties.action.required, undefined);
  assert.equal(s.properties.action.enum[0], 'a');
});

test('schema: não muta o original e tolera entrada ruim', () => {
  const orig = { type: 'object', properties: { a: { type: 'string', required: true } } };
  sanitizeToolParameters(orig);
  assert.equal(orig.properties.a.required, true);
  assert.deepEqual(sanitizeToolParameters(undefined), { type: 'object', properties: {} });
});

test('schema: TODAS as ferramentas carregadas saem válidas para os provedores', async () => {
  const tools = await loadTools();
  assert.ok(tools.length > 50, `poucas tools: ${tools.length}`);
  const bad = [];
  for (const t of tools) badRequired(sanitizeToolParameters(t.parameters), t.name, bad);
  assert.deepEqual(bad, [], `schemas inválidos:\n${bad.join('\n')}`);
  // e a raiz do erro real: ao menos uma tool tinha o vício antes da sanitização
  const had = tools.filter((t) => JSON.stringify(t.parameters || {}).includes('"required":true'));
  assert.ok(had.length >= 1, 'esperava encontrar tools com required:true (as que quebravam o Groq)');
});

// ── 4) memória semântica: sem modelo, não gasta 15 s de Python ──────────────────
test('memória semântica: sem o modelo de embeddings baixado, add/search/count retornam NA HORA', async () => {
  const fakeHome = mkdtempSync(path.join(os.tmpdir(), 'samuel-home-'));
  const old = { USERPROFILE: process.env.USERPROFILE, HOME: process.env.HOME, FORCE: process.env.SEMANTIC_FORCE };
  process.env.USERPROFILE = fakeHome;
  process.env.HOME = fakeHome;
  delete process.env.SEMANTIC_FORCE;
  try {
    const m = await import(`../src/memory/semantic.js?home=${Date.now()}`);
    assert.equal(m.semanticModelReady(), false);
    const t0 = Date.now();
    assert.equal(await m.semanticAdd('conversations', 'x', 'texto', { a: 1 }), null);
    assert.deepEqual(await m.semanticSearch('conversations', 'x'), []);
    assert.equal(await m.semanticCount('conversations'), 0);
    assert.ok(Date.now() - t0 < 500, `demorou ${Date.now() - t0} ms (deveria ser instantâneo)`);
  } finally {
    process.env.USERPROFILE = old.USERPROFILE;
    process.env.HOME = old.HOME;
    if (old.FORCE !== undefined) process.env.SEMANTIC_FORCE = old.FORCE;
  }
});

// ── 5) seleção de ferramentas: nunca "todas as 78" ──────────────────────────────
import { selectRelevantTools } from '../src/pipeline/planGeneration.js';

test('ferramentas: a frase REAL que devolveu 78/78 ("olha ele me ouvindo") agora não manda nenhuma', async () => {
  const tools = await loadTools();
  const msg = 'ei ok Samuel tudo bom bom nesse momento eu gostaria que você olha ele me ouvindo';
  const sel = selectRelevantTools(msg, tools, { maxTools: 8 });
  assert.equal(sel.length, 0, `mandou ${sel.length} ferramentas: ${sel.map((t) => t.name).join(', ')}`);
});

test('ferramentas: pedido real ainda acha a ferramenta certa e respeita o teto', async () => {
  const tools = await loadTools();
  const sel = selectRelevantTools('gera uma imagem de um gato astronauta', tools, { maxTools: 8 });
  assert.ok(sel.length > 0 && sel.length <= 8, `qtd=${sel.length}`);
  assert.ok(sel.some((t) => t.name === 'gerar_imagem'), `esperava gerar_imagem em: ${sel.map((t) => t.name).join(', ')}`);
});

test('ferramentas: nunca devolve o catálogo inteiro, qualquer que seja o texto', async () => {
  const tools = await loadTools();
  for (const m of ['olha isso', 'faz isso pra mim', 'cria algo legal', 'vamos ver o que rola', 'me mostra tudo']) {
    assert.ok(selectRelevantTools(m, tools, { maxTools: 8 }).length <= 8, m);
  }
});
