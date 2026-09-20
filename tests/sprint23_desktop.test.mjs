/**
 * Sprint 23 — Samuel de desktop: achar/abrir programas SEM adivinhar, roteamento por intenção, fidelidade, vazamento JSON.
 * node --env-file=.env --test --test-force-exit tests/sprint23_desktop.test.mjs
 *
 * Os casos vêm da conversa real de 2026-09-20 (vídeo do Lumen / "descubra onde está o capcut").
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { spawn, execSync } from 'node:child_process';
import { resolveApp, scoreName, levenshtein, mergeIndex, listInstalledApps, launchEntry, norm } from '../src/system/appFinder.js';
import { intentToolNames } from '../src/pipeline/intentTools.js';
import { stripToolLeak, createToolLeakGuard } from '../src/tts/toolLeakGuard.js';
import { getToolRisk } from '../src/tools/catalog.js';
import { selectRelevantTools, buildSystemPrompt } from '../src/pipeline/planGeneration.js';

const FAKE = [
  { name: 'CapCut', exe: undefined },
  { name: 'Visual Studio Code' },
  { name: 'Cursor' },
  { name: 'Notepad++' },
  { name: 'Google Chrome' },
  { name: 'Uninstall CapCut' },
];

// ── puros ───────────────────────────────────────────────────────────────────────
test('norm/levenshtein/scoreName básicos', () => {
  assert.equal(norm('  Câpcut! '), 'capcut');
  assert.equal(levenshtein('capcut', 'capcut'), 0);
  assert.ok(scoreName('capcut', 'CapCut') >= 0.99);
  assert.equal(scoreName('xyzqw', 'CapCut'), 0);
});

test('resolveApp: nome certo, alias falado ("ketchup"/"vs code") e ausente → não adivinha', () => {
  assert.equal(resolveApp('capcut', FAKE).best.name, 'CapCut');
  assert.equal(resolveApp('ketchup', FAKE).best.name, 'CapCut'); // como o STT costuma transcrever
  assert.equal(resolveApp('vs code', FAKE).best.name, 'Visual Studio Code');
  const r = resolveApp('photoshop', FAKE);
  assert.ok(!r.best || r.score < 0.8, 'não pode devolver algo confiante para programa inexistente');
});

test('resolveApp: ignora desinstaladores', () => {
  const r = resolveApp('uninstall capcut', FAKE);
  assert.ok(!r.best || !/uninstall/i.test(r.best.name));
});

test('mergeIndex: junta duplicatas pelo nome', () => {
  const m = mergeIndex([{ name: 'CapCut', lnk: 'a.lnk' }, { name: 'capcut', appId: 'x!y' }]);
  assert.equal(m.length, 1);
  assert.equal(m[0].lnk, 'a.lnk');
  assert.equal(m[0].appId, 'x!y');
});

// ── roteamento por intenção (frases reais) ──────────────────────────────────────
test('intent: "descubra onde está o capcut" e "abre o capcut" → abrir_programa', () => {
  assert.ok(intentToolNames('descubra onde está o capcut').includes('abrir_programa'));
  assert.ok(intentToolNames('abre o capcut pra mim').includes('abrir_programa'));
  assert.ok(intentToolNames('lança o cursor').includes('abrir_programa'));
  assert.ok(intentToolNames('abrir o vs code').includes('abrir_programa'));
});

test('intent: pasta/site não vira abrir_programa; conversa comum não força nada', () => {
  assert.ok(!intentToolNames('abre a pasta de downloads').includes('abrir_programa'));
  assert.ok(!intentToolNames('abre o site do youtube').includes('abrir_programa'));
  assert.deepEqual(intentToolNames('olha ele me ouvindo'), []);
  assert.deepEqual(intentToolNames('bom dia samuel'), []);
});

test('intent: organizar / criar vídeo / modelos de IA', () => {
  assert.ok(intentToolNames('organiza minha pasta de downloads').includes('organizar_arquivos'));
  assert.ok(intentToolNames('cria um vídeo explicando o Lumen').includes('video_renderizar'));
  assert.ok(intentToolNames('quais os melhores LLMs do mundo?').includes('modelos_ia'));
  assert.ok(intentToolNames('o que é AGI?').includes('modelos_ia'));
});

test('selectRelevantTools: intenção força a ferramenta mesmo sem sobreposição lexical; teto respeitado', () => {
  const tools = [
    ...Array.from({ length: 30 }, (_, i) => ({ name: `ferramenta_${i}`, description: 'coisa qualquer ' + i })),
    { name: 'abrir_programa', description: 'x' },
    { name: 'file_io', description: 'x' },
    { name: 'python_skill', description: 'x' },
  ];
  const sel = selectRelevantTools('descubra onde está o capcut', tools);
  assert.ok(sel.some((t) => t.name === 'abrir_programa'));
  assert.ok(sel.length <= 8, 'teto de ferramentas: ' + sel.length);
  assert.equal(selectRelevantTools('olha ele me ouvindo', tools).length, 0);
});

// ── vazamento de chamada de ferramenta em JSON (02:58 da conversa real) ─────────
test('leak: JSON {"tool":…} / {"action":…} é cortado; JSON de dados comum passa', () => {
  const vaza = 'Vou criar o vídeo agora. {"tool": "canal_dark_criar_pacote_video", "action": "run", "code": "x"}';
  assert.equal(stripToolLeak(vaza), 'Vou criar o vídeo agora.');
  assert.equal(stripToolLeak('{"action": "abrir"}'), '');
  assert.equal(stripToolLeak('O campo "tool" é usado assim: nome'), 'O campo "tool" é usado assim: nome');
});

test('leak: guard em streaming corta o JSON partido em tokens', () => {
  const g = createToolLeakGuard();
  let all = '';
  for (const tok of ['Certo. ', '{"to', 'ol": "abrir_pro', 'grama", "x": 1}']) all += g.push(tok);
  all += g.flush();
  assert.equal(g.leaked, true);
  assert.ok(!all.includes('{"tool'), all);
  assert.ok(all.startsWith('Certo.'));
});

// ── risco / autorização ─────────────────────────────────────────────────────────
test('catalog: ferramentas novas registradas (default seria "safe")', () => {
  assert.equal(getToolRisk('abrir_programa', {}), 'safe');
  assert.equal(getToolRisk('video_renderizar', {}), 'sensitive');
  assert.equal(getToolRisk('modelos_ia', {}), 'safe');
  assert.equal(getToolRisk('organizar_arquivos', { action: 'planejar' }), 'safe');
  assert.equal(getToolRisk('organizar_arquivos', { action: 'aplicar' }), 'dangerous');
  assert.equal(getToolRisk('organizar_arquivos', { action: 'desfazer' }), 'sensitive');
});

// ── fidelidade no prompt ────────────────────────────────────────────────────────
test('prompt: regra de FIDELIDADE presente (pacote ≠ vídeo, só relatar o confirmado)', () => {
  const p = buildSystemPrompt({ voiceMode: false, tools: [] }) ?? '';
  const txt = typeof p === 'string' ? p : JSON.stringify(p);
  assert.match(txt, /FIDELIDADE/);
  assert.match(txt, /pacote de produ/i);
  assert.match(txt, /Não consegui confirmar/);
});

// ── integração REAL no PC (só se for Windows com o programa instalado) ──────────
const isWin = process.platform === 'win32';

test('real: índice de instalados acha CapCut / VS Code (se instalados) e NÃO acha programa inexistente', { skip: !isWin, timeout: 60000 }, async () => {
  const index = await listInstalledApps({ force: true });
  assert.ok(index.length > 10, 'índice muito pequeno: ' + index.length);
  const names = index.map((e) => e.name).join(' | ');
  const capExe = 'C:/Users/Victor Ads/AppData/Local/CapCut/Apps/CapCut.exe';
  if (existsSync(capExe)) {
    const r = resolveApp('capcut', index);
    assert.ok(r.best && r.score >= 0.8, 'CapCut instalado mas não achado. Índice: ' + names.slice(0, 400));
    assert.ok(r.best.exe || r.best.lnk || r.best.appId, 'sem como lançar');
  }
  const vs = resolveApp('vs code', index);
  if (existsSync('C:/Users/Victor Ads/AppData/Local/Programs/Microsoft VS Code/Code.exe')) {
    assert.ok(vs.best && vs.score >= 0.8, 'VS Code não achado');
  }
  const nada = resolveApp('programa-que-nao-existe-xyz', index);
  assert.ok(!nada.best || nada.score < 0.8);
});

test('real: launchEntry abre o Bloco de Notas, CONFIRMA o processo, e o teste fecha só o PID que criou', { skip: !isWin, timeout: 60000 }, async () => {
  const res = await launchEntry({ name: 'Notepad', exe: 'C:\\Windows\\System32\\notepad.exe' });
  try {
    assert.equal(res.enviado, true, JSON.stringify(res));
    assert.equal(res.verificado, true, 'deveria confirmar o processo: ' + JSON.stringify(res));
    assert.ok(Array.isArray(res.pids) && res.pids.length > 0);
  } finally {
    // fecha SOMENTE processos novos que o próprio teste abriu (nunca um Bloco de Notas que o usuário já tinha)
    for (const pid of res.novos || []) {
      try { execSync(`taskkill /PID ${Number(pid)} /F`, { stdio: 'ignore' }); } catch { /* já fechou */ }
    }
  }
});
