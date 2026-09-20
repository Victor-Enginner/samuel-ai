/**
 * Sprint 22 — persona "Cavaleiro" (técnico, sóbrio, exato). Pedido do usuário em 2026-09-20.
 * node --env-file=.env --test --test-force-exit tests/sprint22_persona.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { estiloAtivo, nivelPoesia, buildEstiloCavaleiro, knightReflex, FALHA_SOBRIA } from '../src/personas/cavaleiro.js';
import { buildSystemPrompt } from '../src/pipeline/planGeneration.js';

const withEnv = (vars, fn) => {
  const old = {};
  for (const k of Object.keys(vars)) { old[k] = process.env[k]; if (vars[k] === undefined) delete process.env[k]; else process.env[k] = vars[k]; }
  try { return fn(); } finally { for (const k of Object.keys(old)) { if (old[k] === undefined) delete process.env[k]; else process.env[k] = old[k]; } }
};
const prompt = (o = {}) => buildSystemPrompt({ name: 'Samuel', voice: 'faber', factsText: '', crossText: '', toolHints: [], inputSource: 'text', ...o });
const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;

test('estilo: ativo por padrão; "neutro" desliga; poesia limitada a 0..2', () => {
  withEnv({ SAMUEL_ESTILO: undefined, SAMUEL_POESIA: undefined }, () => { assert.equal(estiloAtivo(), true); assert.equal(nivelPoesia(), 1); });
  withEnv({ SAMUEL_ESTILO: 'neutro' }, () => assert.equal(estiloAtivo(), false));
  withEnv({ SAMUEL_POESIA: '9' }, () => assert.equal(nivelPoesia(), 2));
  withEnv({ SAMUEL_POESIA: '-3' }, () => assert.equal(nivelPoesia(), 0));
  withEnv({ SAMUEL_POESIA: 'abc' }, () => assert.equal(nivelPoesia(), 1));
});

test('prompt: o tom "levemente informal" da voz faber SAI e o Cavaleiro ENTRA', () => {
  withEnv({ SAMUEL_ESTILO: undefined }, () => {
    const p = prompt();
    assert.ok(p.includes('ESTILO — Cavaleiro técnico'));
    assert.ok(p.includes('EXECUTE primeiro'));
    assert.ok(!p.includes('levemente informal'), 'o tom informal antigo ainda está no prompt');
  });
});

test('prompt: modo neutro devolve EXATAMENTE o comportamento antigo (por voz)', () => {
  withEnv({ SAMUEL_ESTILO: 'neutro' }, () => {
    const p = prompt({ inputSource: 'voice' });
    assert.ok(p.includes('levemente informal'));
    assert.ok(p.includes('2-3 frases curtas'));
    assert.ok(!p.includes('Cavaleiro'));
  });
});

test('prompt: voz → teto de 4 frases densas; texto → pode estender; nenhum manda "2-3 frases curtas"', () => {
  withEnv({ SAMUEL_ESTILO: undefined }, () => {
    const v = prompt({ inputSource: 'voice' });
    assert.ok(v.includes('no máximo 4 frases densas') && v.includes('Posso aprofundar.'));
    assert.ok(!v.includes('2-3 frases curtas'), 'a regra antiga de voz conflita com a nova');
    const t = prompt({ inputSource: 'text' });
    assert.ok(t.includes('TEXTO: estenda-se'));
  });
});

test('poesia: 0 = nenhuma · 1 = rara (não em ações/erros) · 2 = ao fim de toda explicação', () => {
  const b = (n) => withEnv({ SAMUEL_POESIA: String(n) }, () => buildEstiloCavaleiro());
  assert.ok(b(0).includes('Não use imagens poéticas'));
  assert.ok(b(1).includes('RARA') && b(1).includes('NUNCA em confirmação de ação, erro, saudação'));
  assert.ok(b(2).includes('toda resposta explicativa') && b(2).includes('NUNCA em confirmação de ação, erro, saudação'));
});

test('regra de ouro do projeto: com ferramentas, o bloco de estilo vem DEPOIS da seção de tools', () => {
  withEnv({ SAMUEL_ESTILO: undefined }, () => {
    const p = prompt({ toolHints: [{ name: 'ram_usage', hint: 'mede a RAM' }] });
    const iTools = p.indexOf('## 4. TOOLS');
    const iStyle = p.indexOf('ESTILO — Cavaleiro');
    assert.ok(iTools >= 0 && iStyle > iTools, `tools@${iTools} estilo@${iStyle}`);
    assert.ok(p.includes('NUNCA responda como se a ação já tivesse sido feita'), 'perdeu a regra de chamar a tool');
  });
});

test('estilo: o bloco não contém emoji e proíbe os vícios (Claro/Com certeza/exclamação)', () => {
  const b = buildEstiloCavaleiro({ isVoice: true });
  assert.ok(!EMOJI.test(b));
  for (const v of ['Claro', 'Com certeza', 'Ótima pergunta', 'exclamações', 'emojis']) assert.ok(b.includes(v), v);
});

test('reflexos: saudação/agradecimento/despedida/identidade no registro do cavaleiro; hora e data intactas', () => {
  const k = (m, o = 'ORIGINAL') => knightReflex(m, o, { name: 'Samuel', user: 'Vitor' });
  assert.equal(k('oi'), 'Presente, Vitor. Qual a tarefa?');
  assert.equal(k('obrigado'), 'Dever cumprido.');
  assert.equal(k('tchau'), 'Até a próxima vigília.');
  assert.match(k('quem é você'), /^Sou Samuel, agente local de Vitor\./);
  assert.match(k('boa noite'), /^Boa noite, Vitor\. Qual a tarefa\?$/);
  assert.equal(k('que horas são', 'São 02:32.'), 'São 02:32.');
  assert.equal(k('qual a data', 'Hoje é domingo.'), 'Hoje é domingo.');
  for (const m of ['oi', 'obrigado', 'tchau', 'quem é você', 'bom dia']) assert.ok(!/[!]|[\u{1F300}-\u{1FAFF}]/u.test(k(m)), `"${m}" ainda tem ! ou emoji`);
  assert.equal(knightReflex('oi', 'X', { name: 'Samuel' }), 'Presente. Qual a tarefa?'); // sem nome de usuário
});

test('fiação: reflex.js e server.js usam o estilo e a fala de falha sóbria', () => {
  assert.match(readFileSync(new URL('../src/pipeline/reflex.js', import.meta.url), 'utf8'), /knightReflex\(exact, response/);
  const srv = readFileSync(new URL('../src/server.js', import.meta.url), 'utf8');
  assert.ok(srv.includes('FALHA_SOBRIA') && !srv.includes('embananei'));
  assert.ok(FALHA_SOBRIA.length < 80 && !FALHA_SOBRIA.includes('!'));
});
