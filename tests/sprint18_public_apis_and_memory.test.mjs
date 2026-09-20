import test from 'node:test';
import assert from 'node:assert/strict';
import { runPublicApisV2, validateV2Args, __setFetchJson, __resetFetchJson, __clearCache } from '../src/tools/native/public_apis_v2.js';
import { applyTemporalDecay, shouldPromoteToFact, findExpiredFacts, halfLifeDays } from '../src/tools/native/memoria_palace.js';
import { matchPublicApisV2 } from '../src/pipeline/skillFastPath.js';
function mockFetch(routes) {
  __setFetchJson(async (url) => {
    for (const [re, val] of routes) { if (new RegExp(re).test(url)) { if (typeof val === 'function') return val(url); return val; } }
    throw new Error('HTTP 404 mock');
  });
}
test('schema v2 barra params invalidos', () => {
  assert.equal(validateV2Args({ action: 'x' }).ok, false);
  assert.equal(validateV2Args({ action: 'consulta_cep', cep: '123' }).ok, false);
  assert.equal(validateV2Args({ action: 'tabela_fipe' }).ok, false);
  assert.equal(validateV2Args({ action: 'consulta_cep', cep: '01310-100' }).ok, true);
});
test('feriados: parse + proximo + TTS + cache', async () => {
  __clearCache();
  let calls = 0;
  mockFetch([['feriados\\/v1', () => { calls++; return [{ date: '2030-01-01', name: 'Ano Novo', type: 'national' }, { date: '2030-09-07', name: 'Independencia', type: 'national' }]; }]]);
  const r1 = await runPublicApisV2({ action: 'feriados_nacionais', ano: 2030 });
  assert.equal(r1.success, true);
  assert.equal(r1.total, 2);
  assert.ok(r1.proximo && r1.proximo.nome);
  assert.ok(typeof r1.message === 'string' && r1.message.length > 20);
  const r2 = await runPublicApisV2({ action: 'feriados_nacionais', ano: 2030 });
  assert.equal(r2.cached, true);
  assert.equal(calls, 1);
  __resetFetchJson();
});

test('cep: BrasilAPI ok + fallback ViaCEP', async () => {
  __clearCache();
  mockFetch([['brasilapi.*cep', { street: 'Av Paulista', neighborhood: 'Bela Vista', city: 'Sao Paulo', state: 'SP' }]]);
  const ok = await runPublicApisV2({ action: 'consulta_cep', cep: '01310-100' });
  assert.equal(ok.success, true);
  assert.equal(ok.cidade, 'Sao Paulo');
  assert.ok(ok.message.includes('01310-100'));
  __clearCache();
  mockFetch([['brasilapi.*cep', () => { throw new Error('HTTP 404'); }], ['viacep', { logradouro: 'Rua X', bairro: 'Centro', localidade: 'Curitiba', uf: 'PR' }]]);
  const fb = await runPublicApisV2({ action: 'consulta_cep', cep: '80010-000' });
  assert.equal(fb.success, true);
  assert.equal(fb.fonte, 'ViaCEP');
  __resetFetchJson();
});
test('fipe preco + marca + wiki + dicio', async () => {
  __clearCache();
  mockFetch([['fipe\\/preco', { vehicle: 'Honda CG 160', price: 'R$ 15.000', brand: 'Honda', modelYear: 2024 }]]);
  const p = await runPublicApisV2({ action: 'tabela_fipe', codigoFipe: '004063-6' });
  assert.equal(p.success, true);
  assert.ok(p.preco.includes('15.000'));
  __clearCache();
  mockFetch([['fipe\\/marcas', [{ codigo: '1', nome: 'Honda' }, { codigo: '2', nome: 'Yamaha' }]]]);
  const m = await runPublicApisV2({ action: 'tabela_fipe', marca: 'honda', tipoVeiculo: 'motos' });
  assert.equal(m.resultados[0].nome, 'Honda');
  __clearCache();
  mockFetch([['wikipedia', { title: 'Saudade', extract: 'Saudade e um sentimento tipico da lingua portuguesa.', content_urls: { desktop: { page: 'https://pt.wikipedia.org/wiki/Saudade' } } }]]);
  const w = await runPublicApisV2({ action: 'wikipedia_resumo', termo: 'saudade' });
  assert.equal(w.success, true);
  assert.ok(w.message.startsWith('Wikipedia sobre'));
  __clearCache();
  mockFetch([['dicionario-aberto', [{ xml: '<entry><sense><gramGrp>f.</gramGrp><def>Sentimento de falta de algo querido.</def></sense></entry>' }]]]);
  const d = await runPublicApisV2({ action: 'dicionario_significado', palavra: 'saudade' });
  assert.equal(d.success, true);
test('decay meia-vida 180/90 + expiracao', () => {
  assert.equal(halfLifeDays('preferencia'), 180);
  assert.equal(halfLifeDays('temporal'), 90);
  assert.ok(Math.abs(applyTemporalDecay({ categoria: 'preferencia', ageDays: 180 }).weight - 0.5) < 0.001);
  assert.ok(Math.abs(applyTemporalDecay({ categoria: 'temporal', ageDays: 90 }).weight - 0.5) < 0.001);
  assert.equal(applyTemporalDecay({ categoria: 'preferencia', ageDays: 0 }).weight, 1);
  assert.equal(applyTemporalDecay({ categoria: 'temporal', ageDays: 900 }).expired, true);
  assert.ok(applyTemporalDecay({ categoria: 'estatico', ageDays: 365 }).weight > 0.99);
  assert.equal(findExpiredFacts([{ categoria: 'temporal', ageDays: 900 }, { categoria: 'preferencia', ageDays: 1 }]).length, 1);
});
test('promocao: pref/temporal/ordem sobem, comando nao', () => {
  assert.equal(shouldPromoteToFact({ user: 'oi' }).promote, false);
  assert.equal(shouldPromoteToFact({ user: 'abre o spotify' }).promote, false);
  const p1 = shouldPromoteToFact({ user: 'meu nome e Victor e eu prefiro respostas curtas' });
  assert.equal(p1.promote, true);
  assert.equal(p1.categoria, 'preferencia');
  const p2 = shouldPromoteToFact({ user: 'tenho reuniao amanha as 10h sobre o projeto' });
  assert.equal(p2.categoria, 'temporal');
  const p3 = shouldPromoteToFact({ user: 'lembre-se que minha chave pix e 11999999999' });
  assert.equal(p3.categoria, 'estatico');
});
test('fast-path v2 intercepta 4 padroes sem LLM', () => {
  assert.equal(matchPublicApisV2('quando e o proximo feriado?').action, 'feriados_nacionais');
  assert.equal(matchPublicApisV2('feriados deste ano').action, 'feriados_nacionais');
  const c = matchPublicApisV2('qual o cep 01310-100?');
  assert.ok(c && c.action === 'consulta_cep' && c.cep.includes('01310'));
  const s = matchPublicApisV2('o que significa a palavra saudade?');
  assert.ok(s && s.action === 'dicionario_significado' && s.palavra === 'saudade');
  const w = matchPublicApisV2('resumo wikipedia de machu picchu');
  assert.ok(w && w.action === 'wikipedia_resumo' && w.termo.includes('machu'));
  assert.equal(matchPublicApisV2('abre o spotify'), null);
});
test('fast-path regex <100ms', () => {
  const t0 = performance.now();
  for (let i = 0; i < 50; i++) matchPublicApisV2('quando e o proximo feriado deste ano?');
  assert.ok(((performance.now() - t0) / 50) < 100);
});
  assert.ok(d.definicoes[0].toLowerCase().includes('falta'));
  __resetFetchJson();
});