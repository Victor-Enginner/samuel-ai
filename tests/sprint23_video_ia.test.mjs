/**
 * Sprint 23 — video_ia (fal.ai / OpenRouter) contra servidores SIMULADOS: nenhuma chave real, nenhum gasto.
 * node --env-file=.env --test --test-force-exit tests/sprint23_video_ia.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { gerarVideoIa, estimarFal, statusProvedores, PRECOS_FAL } from '../src/media/videoIa.js';
import { findFfmpeg } from '../src/video/videoRenderer.js';
import videoIaTool from '../src/tools/native/video_ia.js';
import { getToolRisk } from '../src/tools/catalog.js';
import { intentToolNames } from '../src/pipeline/intentTools.js';

async function mp4Real() {
  const { ffmpeg } = await findFfmpeg();
  const d = mkdtempSync(join(tmpdir(), 'samuel-mp4-'));
  const f = join(d, 't.mp4');
  execFileSync(ffmpeg, ['-y', '-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=25:duration=2', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', f], { stdio: 'ignore' });
  const b = readFileSync(f);
  rmSync(d, { recursive: true, force: true });
  return b;
}

/** Servidor que imita fal.ai (fila) e OpenRouter (/videos). */
async function servidor(mp4, { statusFinal = 'COMPLETED' } = {}) {
  const log = { reqs: [], auth: [], bodies: [] };
  let polls = 0, orPolls = 0;
  const srv = http.createServer((q, r) => {
    let b = ''; q.on('data', (c) => (b += c));
    q.on('end', () => {
      log.reqs.push(`${q.method} ${q.url}`);
      log.auth.push(q.headers.authorization);
      if (b) try { log.bodies.push(JSON.parse(b)); } catch { /* */ }
      const port = srv.address().port;
      const json = (o, code = 200) => { r.statusCode = code; r.setHeader('content-type', 'application/json'); r.end(JSON.stringify(o)); };
      // ── fal ──
      if (q.method === 'POST' && q.url.startsWith('/fal-ai/')) return json({ request_id: 'rq1', status_url: `http://127.0.0.1:${port}/status/rq1`, response_url: `http://127.0.0.1:${port}/result/rq1` });
      if (q.url === '/status/rq1') return json({ status: ++polls < 2 ? 'IN_QUEUE' : statusFinal, queue_position: 1 });
      if (q.url === '/result/rq1') return json({ video: { url: `http://127.0.0.1:${port}/file.mp4`, content_type: 'video/mp4' } });
      if (q.url === '/file.mp4') { r.setHeader('content-type', 'video/mp4'); return r.end(mp4); }
      // ── openrouter ──
      if (q.method === 'POST' && q.url === '/videos') return json({ id: 'or1', status: 'pending' });
      if (q.url === '/videos/or1') return json(++orPolls < 2 ? { status: 'in_progress' } : { status: 'completed', unsigned_urls: ['x'] });
      if (q.url.startsWith('/videos/or1/content')) { r.setHeader('content-type', 'video/mp4'); return r.end(mp4); }
      if (q.url === '/videos/models') return json({ data: [{ id: 'google/veo-3.1', pricing_skus: {} }] });
      json({ error: 'nf' }, 404);
    });
  });
  await new Promise((res) => srv.listen(0, '127.0.0.1', res));
  const url = `http://127.0.0.1:${srv.address().port}`;
  return { srv, url, log };
}

const envBase = (url, extra = {}) => ({ FAL_KEY: 'chave-de-teste', FAL_QUEUE_URL: url, OPENROUTER_API_KEY: 'or-teste', OPENROUTER_BASE_URL: url, VIDEO_IA_ALLOW_LOCAL: '1', ...extra });

test('estimativa: tabela de referência, resolução, duração mínima e modelo desconhecido', () => {
  assert.equal(estimarFal({ modelo: 'fal-ai/ltx-video' }).usd, 0.02);
  assert.equal(estimarFal({ modelo: 'fal-ai/wan/v2.2-a14b/text-to-video', duracao: 5, resolucao: '480p' }).usd, 0.2);
  assert.equal(estimarFal({ modelo: 'fal-ai/wan/v2.2-a14b/text-to-video', duracao: 10, resolucao: '720p' }).usd, 0.8);
  assert.equal(estimarFal({ modelo: 'fal-ai/ltx-2/text-to-video/fast', duracao: 3 }).usd, 0.24, 'mínimo de 6 s');
  assert.equal(estimarFal({ modelo: 'fal-ai/modelo-x' }), null);
  assert.ok(Object.values(PRECOS_FAL).every((m) => m.fonte.startsWith('https://fal.ai/')));
});

test('fal: gera → baixa → VERIFICA (ffprobe); chave vai só no header; nada sobrescreve', { timeout: 60000 }, async (t) => {
  let mp4; try { mp4 = await mp4Real(); } catch { return t.skip('ffmpeg indisponível'); }
  const { srv, url, log } = await servidor(mp4);
  const home = mkdtempSync(join(tmpdir(), 'samuel-via-'));
  try {
    const r = await gerarVideoIa({ provedor: 'fal', prompt: 'um robô branco andando na chuva neon', duracao: 5, env: envBase(url), home, pollMs: 10 });
    assert.equal(r.sucesso, true);
    assert.equal(r.verificado, true);
    assert.equal(r.provedor, 'fal');
    assert.ok(existsSync(r.arquivo) && r.arquivo.startsWith(home));
    assert.match(r.arquivo, /Videos[\\/]Samuel[\\/]video_ia[\\/]/);
    assert.ok(r.duracao_s > 1 && r.resolucao === '320x240');
    assert.equal(r.custo_estimado_usd, 0.02);
    assert.equal(log.auth[0], 'Key chave-de-teste');
    assert.equal(log.bodies[0].prompt, 'um robô branco andando na chuva neon');
    const r2 = await gerarVideoIa({ provedor: 'auto', prompt: 'um robô branco andando na chuva neon', env: envBase(url), home, pollMs: 10 });
    assert.notEqual(r2.arquivo, r.arquivo, 'segunda geração não pode sobrescrever a primeira');
  } finally { srv.close(); rmSync(home, { recursive: true, force: true }); }
});

test('TRAVA DE CUSTO: passa do limite → recusa ANTES de qualquer requisição paga', async () => {
  const { srv, url, log } = await servidor(Buffer.alloc(10));
  const home = mkdtempSync(join(tmpdir(), 'samuel-via-'));
  try {
    await assert.rejects(() => gerarVideoIa({ provedor: 'fal', modelo: 'fal-ai/wan/v2.2-a14b/text-to-video', resolucao: '720p', duracao: 10, prompt: 'cena longa e cara', env: envBase(url), home }), /passa do limite/);
    assert.equal(log.reqs.length, 0, 'nenhuma chamada ao provedor pode ter sido feita');
    // com o limite elevado pelo usuário, passa a valer
    await assert.rejects(() => gerarVideoIa({ provedor: 'fal', modelo: 'fal-ai/modelo-desconhecido', prompt: 'qualquer coisa aqui', env: envBase(url), home }), /não está na tabela de preços/);
    assert.equal(log.reqs.length, 0);
  } finally { srv.close(); rmSync(home, { recursive: true, force: true }); }
});

test('sem chave → erro honesto que aponta as alternativas GRÁTIS; provedor inexistente recusado', async () => {
  const home = mkdtempSync(join(tmpdir(), 'samuel-via-'));
  try {
    await assert.rejects(() => gerarVideoIa({ provedor: 'auto', prompt: 'um vídeo qualquer', env: {}, home }), /nenhum provedor de vídeo configurado/);
    const r = await videoIaTool.execute({ action: 'gerar', prompt: 'um vídeo qualquer de teste' });
    // (o .env real do usuário pode ter OPENROUTER_API_KEY: nesse caso o erro é outro, mas nunca um vídeo "inventado")
    assert.equal(r.verificado === true, false);
    const s = await videoIaTool.execute({ action: 'status' });
    assert.ok(s.gratis.some((a) => a.ferramenta === 'video_renderizar') && s.gratis.some((a) => a.ferramenta === 'moneyprinter'));
    assert.equal(typeof s.fal.configurado, 'boolean');
    assert.match(s.openrouter.custo, /PAGO/);
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test('fal: falha na fila e URL não-HTTPS (sem override) viram erro, não arquivo', { timeout: 30000 }, async (t) => {
  let mp4; try { mp4 = await mp4Real(); } catch { return t.skip('ffmpeg indisponível'); }
  const home = mkdtempSync(join(tmpdir(), 'samuel-via-'));
  const a = await servidor(mp4, { statusFinal: 'FAILED' });
  try {
    await assert.rejects(() => gerarVideoIa({ provedor: 'fal', prompt: 'vai falhar na fila', env: envBase(a.url), home, pollMs: 10 }), /falhou/);
  } finally { a.srv.close(); }
  const b = await servidor(mp4);
  try {
    await assert.rejects(() => gerarVideoIa({ provedor: 'fal', prompt: 'download inseguro http', env: envBase(b.url, { VIDEO_IA_ALLOW_LOCAL: '0' }), home, pollMs: 10 }), /não-HTTPS/);
  } finally { b.srv.close(); rmSync(home, { recursive: true, force: true }); }
});

test('openrouter: submit → poll → conteúdo autenticado → verificado', { timeout: 60000 }, async (t) => {
  let mp4; try { mp4 = await mp4Real(); } catch { return t.skip('ffmpeg indisponível'); }
  const { srv, url, log } = await servidor(mp4);
  const home = mkdtempSync(join(tmpdir(), 'samuel-via-'));
  try {
    await assert.rejects(() => gerarVideoIa({ provedor: 'openrouter', prompt: 'sem modelo informado', env: envBase(url), home }), /slug do modelo/);
    const r = await gerarVideoIa({ provedor: 'openrouter', modelo: 'google/veo-3.1', prompt: 'um cachorro correndo na praia', duracao: 4, env: envBase(url), home, pollMs: 10 });
    assert.equal(r.verificado, true);
    assert.equal(r.job_id, 'or1');
    assert.equal(r.custo_estimado_usd, null, 'sem estimativa local: valor real vem dos créditos');
    assert.equal(log.auth.every((x) => x === 'Bearer or-teste'), true);
    assert.equal(log.bodies[0].model, 'google/veo-3.1');
    assert.equal(log.bodies[0].duration, 4);
    assert.ok(log.reqs.some((x) => x.startsWith('GET /videos/or1/content')));
    const m = await videoIaTool.execute({ action: 'modelos', provedor: 'auto' });
    assert.ok(m.fal.length >= 3 && m.precos_de_referencia_em);
  } finally { srv.close(); rmSync(home, { recursive: true, force: true }); }
});

test('risco: gerar=dangerous (gasta dinheiro), consultas=safe; roteamento por intenção', () => {
  assert.equal(getToolRisk('video_ia', { action: 'gerar' }), 'dangerous');
  assert.equal(getToolRisk('video_ia', { action: 'estimar' }), 'safe');
  assert.equal(getToolRisk('video_ia', { action: 'status' }), 'safe');
  assert.ok(intentToolNames('usa o veo 3 pra fazer um clipe').includes('video_ia'));
  assert.ok(intentToolNames('gera um vídeo com IA de um robô').includes('video_ia'));
  assert.ok(intentToolNames('cria um vídeo explicando o Lumen').includes('video_renderizar'));
  assert.equal(statusProvedores({}).fal.configurado, false);
});
