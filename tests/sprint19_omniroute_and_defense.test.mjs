import test from 'node:test';
import assert from 'node:assert/strict';
import { getNineRoute, getOmniRoute, consensusCall, listProviders, getRoutingPreview } from '../src/llm/router.js';
import { jailResolve } from '../src/tools/native/file_io.js';
import { approvalGate } from '../src/pipeline/approvalGate.js';
import { runSherlockSelfcheck, __setFetchJson, __resetFetchJson } from '../src/tools/native/sherlock_selfcheck.js';

test('nine_route segue a cascata (cerebras primeiro se disponivel)', () => {
  const chain = getNineRoute();
  assert.ok(chain.length >= 5);
  const names = chain.map((p) => p.name);
  const expected = ['cerebras', 'groq', 'mistral', 'gemini', 'or_qwen3_30b', 'or_auto_free', 'huggingface', 'odysseus', 'ollama'];
  let last = -1;
  for (const n of names) {
    const i = expected.indexOf(n);
    assert.ok(i > last, n + ' fora de ordem na cascata 9');
    last = i;
  }
  assert.ok(names.includes('or_auto_free'));
  assert.ok(names.includes('ollama'));
});

test('omni_route escolhe por restricao', () => {
  const tools = getOmniRoute({ needTools: true }).map((p) => p.name);
  assert.ok(tools.length > 0);
  const reas = getOmniRoute({ needReasoning: true }).map((p) => p.name);
  assert.ok(reas.some((n) => n.startsWith('or_') || n.includes('deepseek') || n.includes('r1') || n === 'gemini_pro'));
  const local = getOmniRoute({ forceLocal: true }).map((p) => p.name);
  assert.ok(local.length > 0 && local.every((n) => n === 'odysseus' || n.startsWith('ollama')));
});

test('consenso: maioria vence (mock sem rede)', async () => {
  const r = await consensusCall({
    chains: [['fast'], ['simple'], ['complex']],
    callArgs: { messages: [{ role: 'user', content: 'x' }] },
    normalize: () => 'ok',
    _execute: async () => ({ content: 'OK', provider: 'mock' }),
  });
  assert.equal(r.content, 'OK');
  assert.equal(r.consensus.total, 3);
  assert.equal(r.consensus.agreed, true);
});

test('consenso: minoria perde (2x SIM vs 1x NAO)', async () => {
  const votes = ['SIM', 'NAO', 'SIM'];
  let i = 0;
  const r = await consensusCall({
    chains: [['fast'], ['simple'], ['complex']],
    callArgs: {},
    normalize: (s) => s,
    _execute: async () => ({ content: votes[i++], provider: 'mock' }),
  });
  assert.equal(r.content, 'SIM');
  assert.equal(r.consensus.votes, 2);
});

test('routing preview expoe omni sem vazar chave', () => {
  const s = JSON.stringify(getRoutingPreview('complex', {}));
  assert.ok(!/sk-or-v1|gsk_|AIza|hf_/.test(s));
});

test('jail bloqueia fora do HOME, permite dentro', () => {
  const bad = jailResolve('C:\\Windows\\System32\\drivers\\etc\\hosts');
  assert.equal(bad.ok, false);
  // Traversal real: da pasta do projeto (samuel-ai) para fora de HOME
  const trav = jailResolve('..\\..\\..\\Windows\\System32\\x');
  assert.equal(trav.ok, false);
  const good = jailResolve('notas.txt');
  assert.equal(good.ok, true);
});

test('approvalGate barra plano fora do jail', async () => {
  const ctx = {
    sessionId: 't-jail', onUpdate: () => {},
    plan: [{ function: { name: 'file_io', arguments: JSON.stringify({ action: 'read', path: 'C:\\Windows\\System32\\x' }) } }],
  };
  const r = await approvalGate(ctx);
  assert.equal(r.stop, true);
  assert.ok(/jail/i.test(r.response));
});

test('sherlock selfcheck: github + checklist sem rede real', async () => {
  __setFetchJson(async () => ({ login: 'octocat', public_repos: 8, email: null, blog: '', company: '', location: '', created_at: '2011-01-01' }));
  const g = await runSherlockSelfcheck({ action: 'github_user', github_user: 'octocat' });
  assert.equal(g.success, true);
  assert.equal(g.total_exposto, 0);
  const bad = await runSherlockSelfcheck({ action: 'github_user', github_user: '!!!' });
  assert.equal(bad.success, false);
  const grav = await runSherlockSelfcheck({ action: 'gravatar', email: 'EU@exemplo.com' });
  assert.ok(grav.url_publica.startsWith('https://gravatar.com/'));
  assert.ok(!grav.url_publica.includes('@'));
  const hibp = await runSherlockSelfcheck({ action: 'haveibeenpwned_status' });
  assert.ok(hibp.url.includes('haveibeenpwned'));
  __resetFetchJson();
});

test('listProviders nao expoe chaves', () => {
  const s = JSON.stringify(listProviders());
  assert.ok(!/sk-or-v1|gsk_|AIza/.test(s));
});
