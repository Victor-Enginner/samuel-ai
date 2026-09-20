/**
 * Sprint 22 — navegação por comando ("modo holograma"), autorização em português claro, skills de leitura, guarda do nome.
 * node --env-file=.env --test --test-force-exit tests/sprint22_nav_gate.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { matchNavCommand, NAV_ROUTES } from '../src/system/navCommands.js';
import { describeToolCall, approvalRequestMessage } from '../src/pipeline/approvalLabel.js';
import { getToolRisk } from '../src/tools/catalog.js';
import { isAssistantNameAsUser } from '../src/system/nameGuard.js';
import { approvalGate, clearSessionApprovals } from '../src/pipeline/approvalGate.js';

// ── navegação ───────────────────────────────────────────────────────────────────
test('nav: comandos para ENTRAR no holograma (texto ou voz transcrita)', () => {
  for (const m of [
    'modo holograma', 'Modo Holograma.', 'iniciar modo holograma', 'Inicia o modo holograma', 'ativar modo holograma',
    'entrar no modo holograma', 'abrir o holograma', 'Samuel, iniciar modo holograma', 'vai para o modo holograma',
    'quero entrar no modo holograma', 'liga o modo holograma por favor', 'ei samuel modo holograma', 'o modo holograma',
    'MODO HOLOGRÁFICO',
  ]) assert.equal(matchNavCommand(m), 'holo', m);
});

test('nav: comandos para VOLTAR ao chat', () => {
  for (const m of ['sair do modo holograma', 'voltar para o chat', 'voltar ao chat', 'fechar o holograma', 'sai do holograma', 'quero voltar para o chat', 'ir para a conversa'])
    assert.equal(matchNavCommand(m), 'main', m);
});

test('nav: conversa comum que só MENCIONA holograma/modo NÃO navega', () => {
  for (const m of [
    'o que é um holograma?', 'me explique o modo holograma do projeto', 'holograma', 'quero criar um holograma de um robô',
    'como funciona um holograma 3d', 'o modo holograma está bonito', 'modo chat', 'modo trabalho', 'iniciar modo trabalho',
    'sair do programa', 'voltar', '', '   ', 'a'.repeat(200),
  ]) assert.equal(matchNavCommand(m), null, JSON.stringify(m).slice(0, 60));
});

test('nav: rotas internas fixas e servidor fiado ao comando', () => {
  assert.deepEqual({ ...NAV_ROUTES }, { holo: '/holo.html', main: '/' });
  const srv = readFileSync(new URL('../src/server.js', import.meta.url), 'utf8');
  assert.ok(srv.includes('matchNavCommand(userMessage)') && srv.includes("type: 'navigate'"));
  // a decisão de navegar vem ANTES do pipeline/LLM (senão o arbiter poderia tratar "modo X" como modo operacional)
  assert.ok(srv.indexOf('matchNavCommand(userMessage)') < srv.indexOf('runPipeline({'));
});

test('nav: frontend principal tem o botão e trata o comando; service worker mudou de versão', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.match(html, /id="holoOpenBtn"[^>]*href="\/holo\.html"/);
  assert.ok(!/title="[^"]*\\"/.test(html.match(/id="holoOpenBtn"[^>]*>/)[0]), 'aspas escapadas com \\" quebram o atributo HTML');
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(app, /case 'navigate':[\s\S]{0,300}\['\/', '\/holo\.html'\]\.includes\(data\.to\)/);
  const sw = readFileSync(new URL('../public/service-worker.js', import.meta.url), 'utf8');
  assert.match(sw, /CACHE_VERSION = 'samuel-ai-v3'/); // cache-first: sem trocar, o botão novo não apareceria
});

// ── autorização clara ───────────────────────────────────────────────────────────
const call = (name, args) => ({ function: { name, arguments: JSON.stringify(args) } });

test('autorização: descreve O QUE será feito, sem nome interno, sem emoji, sem exclamação', () => {
  assert.equal(describeToolCall(call('python_skill', { skill: 'computer_control' })), 'controlar o mouse e o teclado');
  assert.equal(describeToolCall(call('file_io', { action: 'delete', path: 'C:\\x\\a.txt' })), 'apagar o arquivo C:\\x\\a.txt');
  assert.equal(describeToolCall(call('codar', { pasta: 'C:\\proj' })), 'editar código em C:\\proj');
  assert.match(describeToolCall(call('python_skill', { skill: 'nova_skill_x' })), /nova_skill_x/);
  const msg = approvalRequestMessage([describeToolCall(call('python_skill', { skill: 'computer_control' }))]);
  assert.ok(msg.includes('controlar o mouse e o teclado') && msg.includes('"sim"') && msg.includes('"não"'));
  assert.ok(!/python_skill|⚠|!/.test(msg), msg);
});

test('autorização (approvalGate REAL): consulta de RAM passa direto; controlar mouse pede confirmação clara', async () => {
  const sid = 't-s22-' + Date.now();
  const ram = await approvalGate({ sessionId: sid, onUpdate() {}, plan: [call('python_skill', { skill: 'ram_usage' })] });
  assert.deepEqual(ram, {}, 'RAM é leitura pura e não deveria pedir aprovação');

  const mouse = await approvalGate({ sessionId: sid, onUpdate() {}, plan: [call('python_skill', { skill: 'computer_control', args: { acao: 'clique' } })] });
  assert.equal(mouse.stop, true);
  assert.match(mouse.response, /controlar o mouse e o teclado/);
  assert.ok(!/python_skill/.test(mouse.response));
  clearSessionApprovals(sid);
});

test('risco: as 7 skills de leitura são "safe"; as que agem continuam "sensitive"; desconhecida continua "sensitive"', () => {
  for (const s of ['ram_usage', 'cpu_usage', 'disk_usage', 'list_processes', 'check_dns', 'firewall_status', 'network_connections'])
    assert.equal(getToolRisk('python_skill', { skill: s }), 'safe', s);
  for (const s of ['computer_control', 'janela_fechar_todas', 'clipboard_paste', 'port_scanner', 'skill_qualquer_desconhecida'])
    assert.equal(getToolRisk('python_skill', { skill: s }), 'sensitive', s);
});

// ── nome ────────────────────────────────────────────────────────────────────────
test('nome: o do ASSISTENTE nunca vira o do usuário; nomes reais e outras chaves passam', () => {
  assert.equal(isAssistantNameAsUser('nome', 'Samuel', 'Samuel'), true);
  assert.equal(isAssistantNameAsUser('nome_usuario', ' samuel ', 'Samuel'), true);
  assert.equal(isAssistantNameAsUser('nome', 'Vitor', 'Samuel'), false);
  assert.equal(isAssistantNameAsUser('projeto', 'Samuel', 'Samuel'), false);
  const mem = readFileSync(new URL('../src/memory/index.js', import.meta.url), 'utf8');
  assert.ok(mem.includes('isAssistantNameAsUser(k, value)'));
  const rfx = readFileSync(new URL('../src/pipeline/reflex.js', import.meta.url), 'utf8');
  assert.ok(rfx.includes("isAssistantNameAsUser('nome', n, name)"));
});
