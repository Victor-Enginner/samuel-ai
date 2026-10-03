/**
 * Sprint 23 — apps externas (MoneyPrinter, estúdios de IA, Open Notebook, MiniMax CLI): ciclo de vida verificado e tools.
 * node --env-file=.env --test --test-force-exit tests/sprint23_external_apps.test.mjs
 * Usa um app FALSO (servidor HTTP em porta livre) para provar iniciar/verificar/parar sem tocar nos apps reais.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir, homedir } from 'node:os';
import { statusApp, iniciarApp, pararApp, listarApps, getApp, saudavel } from '../src/system/externalApps.js';
import { montarArgs } from '../src/tools/native/minimax_cli.js';
import appsTool from '../src/tools/native/apps_externas.js';
import mpTool from '../src/tools/native/moneyprinter.js';
import { getToolRisk } from '../src/tools/catalog.js';

const livre = () => new Promise((res) => { const s = http.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });

async function appFalso() {
  const dir = mkdtempSync(join(tmpdir(), 'samuel-app-'));
  const port = await livre();
  writeFileSync(join(dir, 'srv.mjs'), `import http from 'node:http'; http.createServer((q,r)=>r.end('ok')).listen(${port},'127.0.0.1');`);
  const registry = { apps: [{ id: 'falso', nome: 'Falso', tipo: 'servico', caminho: dir, marcador: 'srv.mjs', processos: [{ nome: 'web', cmd: ['node', 'srv.mjs'], saude: `http://127.0.0.1:${port}/` }], timeout_s: 20, url: `http://127.0.0.1:${port}/` }] };
  return { dir, port, registry, stateDir: join(dir, '_state') };
}

test('ciclo real: iniciar → só "verificado" com a saúde respondendo → idempotente → parar encerra SÓ o PID dele', { timeout: 60000 }, async () => {
  const { dir, port, registry, stateDir } = await appFalso();
  const o = { registry, stateDir };
  try {
    assert.equal(await saudavel(`http://127.0.0.1:${port}/`), false);
    const r = await iniciarApp('falso', o);
    assert.equal(r.sucesso, true, JSON.stringify(r));
    assert.equal(r.verificado, true);
    assert.ok(r.pids.length === 1);
    assert.equal(await saudavel(`http://127.0.0.1:${port}/`), true);

    const s = await statusApp('falso', o);
    assert.equal(s.rodando, true);
    assert.equal(s.processos_iniciados_pelo_samuel[0].vivo, true);

    const again = await iniciarApp('falso', o);
    assert.equal(again.ja_estava_rodando, true, 'não pode subir uma segunda instância');

    const p = await pararApp('falso', o);
    assert.equal(p.sucesso, true, JSON.stringify(p));
    assert.equal(p.ainda_respondendo, false);
    assert.equal(await saudavel(`http://127.0.0.1:${port}/`), false);
  } finally {
    await pararApp('falso', o).catch(() => {});
    rmSync(dir, { recursive: true, force: true });
  }
});

test('parar NÃO mata processo que não foi iniciado pelo Samuel', { timeout: 30000 }, async () => {
  const { dir, port, registry, stateDir } = await appFalso();
  const externo = http.createServer((q, r) => r.end('meu')).listen(port, '127.0.0.1');
  try {
    const p = await pararApp('falso', { registry, stateDir });
    assert.match(p.aviso, /NÃO foi iniciado pelo Samuel/);
    assert.deepEqual(p.encerrados, []);
    assert.equal(await saudavel(`http://127.0.0.1:${port}/`), true, 'o processo do usuário continua vivo');
  } finally { externo.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('iniciar recusa com pré-requisito ausente (explica o bloqueio, não tenta às cegas)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'samuel-app-'));
  writeFileSync(join(dir, 'docker-compose.yml'), 'x');
  const registry = { apps: [{ id: 'dock', nome: 'D', tipo: 'docker', caminho: dir, marcador: 'docker-compose.yml', exige: ['comando-inexistente-xyz'], processos: [{ nome: 'c', cmd: ['docker', 'compose', 'up'], saude: 'http://127.0.0.1:1/' }] }] };
  try {
    const r = await iniciarApp('dock', { registry, stateDir: join(dir, 's') });
    assert.equal(r.sucesso, false);
    assert.equal(r.iniciado, false);
    assert.match(r.bloqueios.join(' '), /comando-inexistente-xyz não está instalado/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('id desconhecido é rejeitado (o modelo não injeta comando/caminho)', async () => {
  assert.throws(() => getApp('rm -rf /'), /app desconhecido/);
  const r = await appsTool.execute({ action: 'iniciar', id: '../../windows' });
  assert.equal(r.sucesso, false);
  assert.match(r.error, /app desconhecido/);
  const sem = await appsTool.execute({ action: 'iniciar' });
  assert.equal(sem.sucesso, false);
});

test('registro real: 11 apps, campos obrigatórios, portas sem conflito, npm install sem scripts', async () => {
  const reg = JSON.parse(readFileSync(new URL('../data/apps_externas.json', import.meta.url), 'utf8'));
  assert.deepEqual(reg.apps.map((a) => a.id).sort(), ['awesome-ai-hacking-agents', 'awesome-cli-coding-agents', 'fooocus', 'halofy', 'minimax-cli', 'moneyprinter', 'open-generative-ai', 'open-higgsfield-ai', 'open-notebook', 'openhands', 'public-apis']);
  const portas = [];
  for (const a of reg.apps) {
    assert.ok(a.nome && a.tipo && a.caminho && a.custo && Array.isArray(a.requer), a.id);
    for (const p of a.processos || []) if (p.saude) portas.push(new URL(p.saude).port);
    for (const s of a.instalar || []) if (s.cmd[0] === 'npm' && s.cmd[1] === 'install' && !s.cmd.includes('-g')) assert.ok(s.cmd.includes('--ignore-scripts'), `${a.id}: npm install sem --ignore-scripts`);
  }
  assert.equal(new Set(portas).size, portas.length, 'portas de saúde duplicadas: ' + portas);
});

test('listar (real): estrutura e bloqueios coerentes com o PC (sem iniciar nada)', { timeout: 60000 }, async () => {
  const l = await listarApps();
  const por = Object.fromEntries(l.map((a) => [a.id, a]));
  assert.equal(l.length, 11);
  assert.ok(por['open-notebook'].bloqueio_principal === null || /docker/i.test(por['open-notebook'].bloqueio_principal), 'sem Docker o Open Notebook deve estar bloqueado por Docker');
  assert.equal(typeof por.moneyprinter.presente, 'boolean');
  assert.equal(por['minimax-cli'].custo.startsWith('PAGO'), true);
});

// ── minimax_cli: sem shell, sem injeção, saída só no HOME ───────────────────────
test('minimax: argv estruturado — texto malicioso vira UM argumento; nada de shell', () => {
  const { args } = montarArgs({ comando: 'texto', texto: 'oi & calc.exe | del *' });
  assert.deepEqual(args.slice(0, 3), ['text', 'chat', '--message']);
  assert.equal(args[3], 'oi & calc.exe | del *');
  assert.equal(args.filter((a) => a.includes('calc')).length, 1);
});

test('minimax: saída fora do HOME recusada; padrão fica em Pictures/Samuel/minimax; texto com "-" recusado', () => {
  assert.throws(() => montarArgs({ comando: 'imagem', texto: 'gato', saida: 'C:\\Windows\\x.jpg' }), /dentro da sua pasta/);
  const p = montarArgs({ comando: 'imagem', texto: 'gato' });
  assert.ok(p.saida.startsWith(join(homedir(), 'Pictures', 'Samuel', 'minimax')));
  assert.ok(p.args.includes('--out'));
  assert.throws(() => montarArgs({ comando: 'texto', texto: '--api-key x' }), /não pode começar/);
  const v = montarArgs({ comando: 'video', texto: 'x', duracao: 99 });
  assert.equal(v.args[v.args.indexOf('--duration') + 1], '15', 'duração limitada a 15 s');
  assert.throws(() => montarArgs({ comando: 'apagar', texto: 'x' }), /desconhecido/);
});

// ── moneyprinter: offline honesto + payload seguro contra API falsa ─────────────
test('moneyprinter: API fora do ar → resposta honesta (não finge)', async () => {
  const antes = process.env.MONEYPRINTER_URL;
  process.env.MONEYPRINTER_URL = `http://127.0.0.1:${await livre()}`;
  try {
    const r = await mpTool.execute({ action: 'gerar', tema: 'oceano' });
    assert.equal(r.sucesso, false);
    assert.equal(r.api_no_ar, false);
    assert.match(r.aviso, /iniciar id=moneyprinter/);
  } finally { antes === undefined ? delete process.env.MONEYPRINTER_URL : (process.env.MONEYPRINTER_URL = antes); }
});

test('moneyprinter: gerar enfileira com upload no YouTube SEMPRE desligado; enfileirado ≠ vídeo pronto', { timeout: 30000 }, async () => {
  let corpo = null;
  const srv = http.createServer((q, r) => {
    let b = ''; q.on('data', (c) => (b += c));
    q.on('end', () => {
      r.setHeader('content-type', 'application/json');
      if (q.url === '/api/models') return r.end(JSON.stringify({ status: 'success', models: ['m1'], default: 'm1' }));
      if (q.url === '/api/generate') { corpo = JSON.parse(b); return r.end(JSON.stringify({ status: 'success', jobId: 'j1' })); }
      if (q.url === '/api/jobs/j1') return r.end(JSON.stringify({ status: 'success', job: { id: 'j1', state: 'queued', resultPath: null } }));
      if (q.url.startsWith('/api/jobs/j1/events')) return r.end(JSON.stringify({ status: 'success', events: [{ level: 'info', message: 'entrou na fila' }] }));
      r.statusCode = 404; r.end('{}');
    });
  });
  await new Promise((res) => srv.listen(0, '127.0.0.1', res));
  const antes = process.env.MONEYPRINTER_URL;
  process.env.MONEYPRINTER_URL = `http://127.0.0.1:${srv.address().port}`;
  try {
    const r = await mpTool.execute({ action: 'gerar', tema: 'mistérios do oceano', paragrafos: 99, musica: true });
    assert.equal(r.sucesso, true);
    assert.equal(r.video_pronto, false);
    assert.equal(r.job_id, 'j1');
    assert.equal(corpo.automateYoutubeUpload, false, 'publicação automática é proibida');
    assert.equal(corpo.paragraphNumber, 5, 'limitado a 5');
    assert.equal(corpo.videoSubject, 'mistérios do oceano');
    const j = await mpTool.execute({ action: 'job', job_id: 'j1' });
    assert.equal(j.estado, 'queued');
    assert.equal(j.video_pronto, false);
    assert.deepEqual(j.ultimos_eventos, ['info entrou na fila']);
    assert.equal((await mpTool.execute({ action: 'gerar', tema: 'x' })).sucesso, false, 'tema curto demais');
  } finally { srv.close(); antes === undefined ? delete process.env.MONEYPRINTER_URL : (process.env.MONEYPRINTER_URL = antes); }
});

test('risco: instalar=dangerous, iniciar/parar/gerar/executar=sensitive, consultas=safe', () => {
  assert.equal(getToolRisk('apps_externas', { action: 'instalar' }), 'dangerous');
  assert.equal(getToolRisk('apps_externas', { action: 'iniciar' }), 'sensitive');
  assert.equal(getToolRisk('apps_externas', { action: 'listar' }), 'safe');
  assert.equal(getToolRisk('moneyprinter', { action: 'gerar' }), 'sensitive');
  assert.equal(getToolRisk('moneyprinter', { action: 'job' }), 'safe');
  assert.equal(getToolRisk('minimax_cli', { action: 'executar', comando: 'video' }), 'sensitive');
  assert.equal(getToolRisk('minimax_cli', { action: 'status' }), 'safe');
});
