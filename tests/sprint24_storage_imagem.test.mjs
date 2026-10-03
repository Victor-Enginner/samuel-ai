/**
 * Sprint 24 — armazenamento em outro disco (D:) e imagem local (stable-diffusion.cpp + Z-Image-Turbo).
 * node --env-file=.env --test --test-force-exit tests/sprint24_storage_imagem.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync, truncateSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { dirModelos, dirMidia, raizesPermitidas, dentroDePermitida } from '../src/system/storage.js';
import { montarArgs, baixadoPorCompleto, dimensoesPng, ARQUIVOS } from '../src/tools/native/imagem_local.js';
import imagemTool from '../src/tools/native/imagem_local.js';
import { resolveOutDir } from '../src/video/videoRenderer.js';
import { getToolRisk } from '../src/tools/catalog.js';
import { intentToolNames } from '../src/pipeline/intentTools.js';

const ENV = { SAMUEL_MODELS_DIR: 'D:/Samuel/modelos', SAMUEL_MEDIA_DIR: 'D:/Samuel/midia' };

test('storage: sem env fica no HOME; com env (HOME real) vai para o D:; HOME falso ignora o env (testes isolados)', () => {
  const casa = 'C:/Users/Alguem';
  assert.match(dirMidia({ env: {}, home: casa }), /Pictures[\\/]Samuel$/);
  assert.match(dirModelos({ env: {}, home: casa }), /Samuel[\\/]modelos$/);
  assert.match(dirMidia({ env: ENV, home: casa }), /Users[\\/]Alguem/, 'HOME falso não herda o D:');
});

test('storage: só grava em HOME + pastas configuradas; raiz de drive e sistema nunca', async () => {
  const { homedir } = await import('node:os');
  const opts = { env: ENV, home: homedir() };
  assert.ok(dentroDePermitida('D:/Samuel/midia/imagens/a.png', opts));
  assert.ok(dentroDePermitida('D:/Samuel/modelos/z-image/x.gguf', opts));
  assert.ok(!dentroDePermitida('D:/qualquer-coisa.png', opts), 'D:\ solto não é permitido');
  assert.ok(!dentroDePermitida('C:/Windows/System32/x.dll', opts));
  assert.ok(!raizesPermitidas({ env: { SAMUEL_MEDIA_DIR: 'D:/' }, home: homedir() }).some((r) => /^d:\?$/i.test(r)), 'raiz de drive nunca vale como pasta permitida');
});

test('vídeo: resolveOutDir continua recusando fora do HOME e respeita HOME falso', () => {
  const casa = mkdtempSync(join(tmpdir(), 'samuel-st-'));
  try {
    assert.throws(() => resolveOutDir('C:/Windows/Temp/x', 'v', casa), /fora do HOME/);
    assert.match(resolveOutDir(undefined, 'Meu Vídeo', casa), /Pictures[\\/]Samuel[\\/]videos[\\/]\d{4}-\d\d-\d\d_meu-video$/);
  } finally { rmSync(casa, { recursive: true, force: true }); }
});

test('imagem_local: argv sem shell com as flags do exemplo oficial; limites e recusas', () => {
  const a = montarArgs({ prompt: 'white robot & calc.exe', largura: 1000, altura: 100, passos: 99, semente: 7, saida: 'D:/x.png', pasta: 'D:/m' });
  const v = (k) => a[a.indexOf(k) + 1];
  assert.equal(v('-W'), '768', 'largura limitada a 768'); assert.equal(v('-H'), '256', 'altura mínima 256');
  assert.equal(v('--steps'), '20'); assert.equal(v('--cfg-scale'), '1.0'); assert.equal(v('--seed'), '7');
  assert.ok(a.includes('--offload-to-cpu') && a.includes('--diffusion-fa'));
  assert.equal(v('-p'), 'white robot & calc.exe', 'texto malicioso é UM argumento');
  assert.ok(v('--diffusion-model').endsWith(ARQUIVOS.difusao));
  assert.throws(() => montarArgs({ prompt: '--help', saida: 'x', pasta: 'y' }), /não pode começar/);
  assert.throws(() => montarArgs({ prompt: 'x', saida: 'x', pasta: 'y' }), /3 a 1500/);
});

test('download parcial NUNCA conta como pronto (arquivo reservado + pedaços incompletos)', () => {
  const d = mkdtempSync(join(tmpdir(), 'samuel-dl-'));
  try {
    const f = join(d, 'm.gguf');
    writeFileSync(f, ''); truncateSync(f, 20 * 1024 * 1024); // reservado: 20 MB = 3 pedaços de 8 MB
    writeFileSync(f + '.partes.json', JSON.stringify([0, 1]));
    assert.equal(baixadoPorCompleto(f).completo, false);
    writeFileSync(f + '.partes.json', JSON.stringify([0, 1, 2]));
    assert.equal(baixadoPorCompleto(f).completo, true);
    assert.equal(baixadoPorCompleto(join(d, 'nao-existe')).completo, false);
    const g = join(d, 'manual.gguf'); writeFileSync(g, 'abc');
    assert.equal(baixadoPorCompleto(g).completo, true, 'sem sidecar (colocado à mão) vale o tamanho');
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('PNG: lê dimensões do cabeçalho; ferramenta é honesta quando os modelos não estão prontos', async () => {
  const d = mkdtempSync(join(tmpdir(), 'samuel-png-'));
  try {
    const png = Buffer.alloc(33); Buffer.from([0x89]).copy(png, 0); png.write('PNG', 1, 'ascii'); png.writeUInt32BE(512, 16); png.writeUInt32BE(768, 20);
    writeFileSync(join(d, 'a.png'), png);
    assert.deepEqual(dimensoesPng(join(d, 'a.png')), { largura: 512, altura: 768 });
    writeFileSync(join(d, 'b.png'), 'não sou png');
    assert.equal(dimensoesPng(join(d, 'b.png')), null);
  } finally { rmSync(d, { recursive: true, force: true }); }
  const st = await imagemTool.execute({ action: 'status' });
  assert.equal(typeof st.pronto, 'boolean');
  if (!st.pronto) { const g = await imagemTool.execute({ action: 'gerar', prompt: 'um robô branco' }); assert.equal(g.sucesso, false); assert.ok(g.aviso || g.error); }
});

test('risco e roteamento: gerar=sensitive; "imagem por IA local" → imagem_local', () => {
  assert.equal(getToolRisk('imagem_local', { action: 'gerar' }), 'sensitive');
  assert.equal(getToolRisk('imagem_local', { action: 'status' }), 'safe');
  assert.ok(intentToolNames('gera uma imagem por ia local de um robô').includes('imagem_local'));
  assert.ok(intentToolNames('usa o stable diffusion').includes('imagem_local'));
  assert.ok(!intentToolNames('bom dia samuel').includes('imagem_local'));
});

// ── gerar_imagem: cascata com camada local e mensagem de erro HONESTA (sem gastar nada) ──
import gerarImagem from '../src/tools/native/gerar_imagem.js';
import { motivoLocalIndisponivel } from '../src/tools/native/imagem_local.js';

test('gerar_imagem sem nenhum motor: diz o estado de CADA camada e não finge sucesso', async () => {
  const salvo = {};
  for (const k of ['FREELLMAPI_URL', 'CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID', 'CF_ACCOUNT_ID']) { salvo[k] = process.env[k]; delete process.env[k]; }
  try {
    const r = await gerarImagem.execute({ descricao: 'um robô branco de olhos vermelhos' });
    if (r.success) return; // se os modelos locais já terminaram de baixar, gerar de verdade também é um resultado válido
    assert.equal(r.success, false);
    assert.match(r.message, /Nenhum motor de imagem funcionou/);
    assert.match(r.message, /local:/);
    assert.match(r.message, /FreeLLMAPI: FREELLMAPI_URL não configurada/);
    assert.match(r.message, /Cloudflare: sem CLOUDFLARE_API_TOKEN/);
    assert.match(r.message, /Agnes: só é usada se você pedir/);
  } finally { for (const [k, v] of Object.entries(salvo)) v === undefined ? delete process.env[k] : (process.env[k] = v); }
});

test('motivoLocalIndisponivel: null quando pronto; texto claro quando não', () => {
  const m = motivoLocalIndisponivel();
  assert.ok(m === null || /baixando|não instalado/.test(m), String(m));
});
