/**
 * Sprint 23 — organizador de arquivos seguro, base de modelos de IA e renderizador de vídeo (partes puras + injeção).
 * node --env-file=.env --test --test-force-exit tests/sprint23_organizer_kb.test.mjs
 * O organizador roda num "HOME" falso (pasta temporária): nenhum arquivo real do usuário é tocado.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, utimesSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { planejar, aplicar, desfazer, categoriaDe, validarPasta, resolverPasta } from '../src/system/fileOrganizer.js';
import modelos, { buscar, idadeDias } from '../src/tools/native/modelos_ia.js';
import { buildSrt, slugify, resolveOutDir, validateScenes, renderVideo, probe, findFfmpeg } from '../src/video/videoRenderer.js';
import organizarTool from '../src/tools/native/organizar_arquivos.js';

const velho = (p) => { const t = new Date(Date.now() - 3 * 86_400_000); utimesSync(p, t, t); };

function cenario() {
  const home = mkdtempSync(join(tmpdir(), 'samuel-org-'));
  const data = join(home, '_plans');
  const dl = join(home, 'Downloads');
  mkdirSync(dl, { recursive: true });
  const f = (nome, txt = 'x', old = true) => { const p = join(dl, nome); writeFileSync(p, txt); if (old) velho(p); return p; };
  return { home, data, dl, f, opts: { home, dataDir: data } };
}

// ── organizador ─────────────────────────────────────────────────────────────────
test('categoriaDe: extensões conhecidas e desconhecidas', () => {
  assert.equal(categoriaDe('foto.JPG'), 'Imagens');
  assert.equal(categoriaDe('a.pdf'), 'Documentos');
  assert.equal(categoriaDe('setup.exe'), 'Instaladores');
  assert.equal(categoriaDe('sem_extensao'), null);
  assert.equal(categoriaDe('x.abcxyz'), null);
});

test('planejar NÃO move nada; agrupa por tipo; ignora atalho/recente/oculto/desconhecido/subpasta', () => {
  const { home, dl, f, opts } = cenario();
  try {
    f('a.jpg'); f('b.png'); f('c.pdf'); f('d.mp4');
    f('atalho.lnk'); f('.oculto.txt'); f('estranho.qwerty'); f('recente.pdf', 'x', false);
    mkdirSync(join(dl, 'MinhaPasta'));
    const p = planejar('downloads', opts);
    assert.equal(p.moves.length, 4);
    assert.deepEqual(p.resumo, { Imagens: 2, Documentos: 1, Videos: 1 });
    const motivos = Object.fromEntries(p.ignorados.map((i) => [i.nome, i.motivo]));
    assert.match(motivos['atalho.lnk'], /atalho/);
    assert.match(motivos['recente.pdf'], /poucos minutos/);
    assert.match(motivos['.oculto.txt'], /oculto/);
    assert.match(motivos['estranho.qwerty'], /desconhecido/);
    assert.match(motivos['MinhaPasta'], /subpasta/);
    // nada mudou no disco
    assert.ok(existsSync(join(dl, 'a.jpg')) && existsSync(join(dl, 'c.pdf')));
    assert.ok(!existsSync(join(dl, 'Imagens')));
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test('aplicar move; desfazer devolve tudo; pastas criadas e vazias somem', () => {
  const { home, dl, f, opts } = cenario();
  try {
    f('a.jpg', 'AAA'); f('c.pdf', 'CCC');
    const p = planejar('downloads', opts);
    const r = aplicar(p.id, opts);
    assert.equal(r.movidos, 2);
    assert.equal(readFileSync(join(dl, 'Imagens', 'a.jpg'), 'utf8'), 'AAA');
    assert.ok(!existsSync(join(dl, 'a.jpg')));
    const u = desfazer(p.id, opts);
    assert.equal(u.devolvidos, 2);
    assert.equal(readFileSync(join(dl, 'a.jpg'), 'utf8'), 'AAA');
    assert.ok(!existsSync(join(dl, 'Imagens')), 'pasta criada pelo plano deveria ter sumido');
    assert.throws(() => aplicar(p.id, opts), /desfeito/); // não reaplica plano usado
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test('NUNCA sobrescreve: destino existente vira "nome (2).ext"; conteúdo antigo preservado', () => {
  const { home, dl, f, opts } = cenario();
  try {
    mkdirSync(join(dl, 'Imagens'));
    writeFileSync(join(dl, 'Imagens', 'a.jpg'), 'ORIGINAL-DO-USUARIO');
    f('a.jpg', 'NOVO');
    const p = planejar('downloads', opts);
    aplicar(p.id, opts);
    assert.equal(readFileSync(join(dl, 'Imagens', 'a.jpg'), 'utf8'), 'ORIGINAL-DO-USUARIO');
    assert.equal(readFileSync(join(dl, 'Imagens', 'a (2).jpg'), 'utf8'), 'NOVO');
    desfazer(p.id, opts);
    assert.equal(readFileSync(join(dl, 'a.jpg'), 'utf8'), 'NOVO');
    assert.equal(readFileSync(join(dl, 'Imagens', 'a.jpg'), 'utf8'), 'ORIGINAL-DO-USUARIO', 'não pode apagar a pasta/arquivo pré-existente');
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test('aplicar revalida: arquivo alterado depois do plano é pulado', () => {
  const { home, dl, f, opts } = cenario();
  try {
    const a = f('a.jpg', 'AAA'); f('b.jpg', 'BBB');
    const p = planejar('downloads', opts);
    writeFileSync(a, 'AAA-MODIFICADO-DEPOIS'); // tamanho mudou
    const r = aplicar(p.id, opts);
    assert.equal(r.movidos, 1);
    assert.equal(r.pulados.length, 1);
    assert.match(r.pulados[0].motivo, /mudou/);
    assert.ok(existsSync(a), 'o arquivo alterado tem que ficar onde estava');
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test('desfazer não sobrescreve se algo ocupou o lugar original', () => {
  const { home, dl, f, opts } = cenario();
  try {
    f('a.jpg', 'AAA');
    const p = planejar('downloads', opts);
    aplicar(p.id, opts);
    writeFileSync(join(dl, 'a.jpg'), 'ARQUIVO-NOVO-DO-USUARIO');
    const u = desfazer(p.id, opts);
    assert.equal(u.devolvidos, 0);
    assert.match(u.problemas[0].motivo, /não sobrescrevo/);
    assert.equal(readFileSync(join(dl, 'a.jpg'), 'utf8'), 'ARQUIVO-NOVO-DO-USUARIO');
    assert.ok(existsSync(join(dl, 'Imagens', 'a.jpg')), 'arquivo movido continua guardado');
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test('modo por_mes cria Categoria/ano/mês', () => {
  const { home, dl, f, opts } = cenario();
  try {
    f('a.jpg');
    const p = planejar('downloads', { ...opts, modo: 'por_mes' });
    assert.match(p.moves[0].para, /Imagens[\\/]\d{4}[\\/]\d\d-[a-z]{3}[\\/]a\.jpg$/);
    aplicar(p.id, opts);
    assert.ok(existsSync(p.moves[0].para));
    desfazer(p.id, opts);
    assert.ok(existsSync(join(dl, 'a.jpg')));
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test('PROTEÇÕES: raiz do HOME, drive, fora do HOME, AppData, pasta de projeto', () => {
  const { home, dl, opts } = cenario();
  try {
    assert.throws(() => planejar(home, opts), /raiz do seu usuário/);
    assert.throws(() => planejar('C:\\', opts), /raiz de um drive|só organizo/);
    assert.throws(() => planejar('C:\\Windows', opts), /só organizo pastas dentro/);
    assert.throws(() => planejar(tmpdir(), opts), /só organizo pastas dentro/);
    mkdirSync(join(home, 'AppData', 'Local'), { recursive: true });
    assert.throws(() => planejar(join(home, 'AppData', 'Local'), opts), /protegida/);
    mkdirSync(join(home, 'meu-projeto'));
    writeFileSync(join(home, 'meu-projeto', 'package.json'), '{}');
    assert.throws(() => planejar(join(home, 'meu-projeto'), opts), /PROJETO/);
    mkdirSync(join(dl, '.git'));
    assert.throws(() => planejar(dl, opts), /PROJETO/);
    assert.throws(() => planejar('', opts), /informe a pasta/);
    assert.throws(() => planejar(join(home, 'nao-existe'), opts), /não existe/);
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test('link simbólico não é movido (se o SO permitir criar)', () => {
  const { home, dl, f, opts } = cenario();
  try {
    const alvo = f('real.jpg');
    try { symlinkSync(alvo, join(dl, 'link.jpg')); } catch { return; /* sem privilégio p/ symlink: ignora */ }
    const p = planejar('downloads', opts);
    assert.ok(!p.moves.some((m) => m.de.endsWith('link.jpg')));
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test('ferramenta: risco por ação e fluxo planejar→aplicar exige plano_id', async () => {
  const r = await organizarTool.execute({ action: 'aplicar' });
  assert.equal(r.sucesso, false);
  const bad = await organizarTool.execute({ action: 'planejar', pasta: 'C:\\Windows' });
  assert.equal(bad.sucesso, false);
  assert.match(bad.error, /só organizo/);
  const inv = await organizarTool.execute({ action: 'aplicar', plano_id: '../../etc/passwd' });
  assert.equal(inv.sucesso, false);
  assert.match(inv.error, /inválido/);
});

test('resolverPasta: apelidos em português', () => {
  assert.match(resolverPasta('Área de Trabalho', 'H:\\u'), /Desktop$/);
  assert.match(resolverPasta('downloads', 'H:\\u'), /Downloads$/);
});

// ── base de modelos de IA ───────────────────────────────────────────────────────
test('modelos_ia: buscar acha clássico (BERT) com fonte, data e confiança', async () => {
  const r = await modelos.execute({ acao: 'buscar', consulta: 'bert' });
  assert.equal(r.encontrado, true);
  const bert = r.resultados.find((m) => m.nome === 'BERT');
  assert.ok(bert.fontes[0].startsWith('https://arxiv.org/'));
  assert.ok(bert.verificado_em && bert.confianca);
});

test('modelos_ia: NÃO inventa — modelo inexistente devolve "não consta"', async () => {
  const r = await modelos.execute({ acao: 'buscar', consulta: 'supermodelo-zeta-9000' });
  assert.equal(r.encontrado, false);
  assert.match(r.mensagem, /não consta/);
  assert.match(r.mensagem, /não vou inferir/i);
});

test('modelos_ia: AGI — sem consenso e nenhum sistema declarado AGI', async () => {
  const r = await modelos.execute({ acao: 'agi' });
  assert.match(r.agi.resumo, /não existe consenso/i);
  assert.match(r.agi.resumo, /nenhum sistema/i);
  assert.ok(r.agi.fontes.length >= 1);
});

test('modelos_ia: listar clássicos ordena do mais antigo e inclui os que existem até hoje', async () => {
  const r = await modelos.execute({ acao: 'listar', categoria: 'classico' });
  const anos = r.resultados.map((m) => m.ano);
  assert.deepEqual(anos, [...anos].sort((a, b) => a - b));
  assert.equal(r.resultados[0].nome, 'Perceptron');
  assert.ok(r.resultados.every((m) => m.existe_hoje && m.fontes.length));
});

test('modelos_ia: toda entrada tem fontes https, data ISO e confiança válida; aviso de defasagem funciona', async () => {
  const r = await modelos.execute({ acao: 'listar' });
  for (const m of r.resultados) {
    assert.ok(m.fontes.every((u) => /^https:\/\//.test(u)), m.nome);
    assert.match(m.verificado_em, /^\d{4}-\d\d-\d\d$/);
    assert.ok(['alta', 'media', 'baixa'].includes(m.confianca), m.nome);
  }
  assert.ok(idadeDias('2020-01-01') > 90);
  assert.equal(buscar('xyz-nada').length, 0);
});

// ── renderizador de vídeo ───────────────────────────────────────────────────────
test('video: slugify / SRT proporcional / validação de cenas / saída só dentro do HOME', () => {
  assert.equal(slugify('Como funciona o Lumen — ação!'), 'como-funciona-o-lumen-acao');
  const srt = buildSrt([{ texto: 'Primeira frase. Segunda frase maior aqui.', duracao: 10, pausa: 1 }, { texto: 'Outra.', duracao: 2, pausa: 0 }]);
  assert.match(srt, /^1\n00:00:00,000 --> 00:00:0\d,\d{3}\nPrimeira frase\./);
  assert.match(srt, /3\n00:00:11,000 --> 00:00:13,000\nOutra\./);
  assert.throws(() => validateScenes([]), /ao menos 1/);
  assert.throws(() => validateScenes([{ titulo: 'a', texto: '  ' }]), /sem texto/);
  assert.throws(() => validateScenes([{ titulo: 'a', texto: 'x'.repeat(1300) }]), /máx/);
  const home = mkdtempSync(join(tmpdir(), 'samuel-vid-'));
  try {
    assert.throws(() => resolveOutDir('C:\\Windows\\Temp\\x', 'v', home), /fora do HOME/);
    assert.throws(() => resolveOutDir(home, 'v', home), /subpasta/);
    const d1 = resolveOutDir(undefined, 'Meu Vídeo', home);
    assert.match(d1, /Pictures[\\/]Samuel[\\/]videos[\\/]\d{4}-\d\d-\d\d_meu-video$/);
    mkdirSync(d1, { recursive: true });
    assert.match(resolveOutDir(undefined, 'Meu Vídeo', home), /_meu-video_2$/); // não reaproveita/sobrescreve
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test('video: renderização REAL com voz sintética injetada (ffmpeg+Pillow) e verificação por ffprobe', { timeout: 120000 }, async (t) => {
  let bins;
  try { bins = await findFfmpeg(); } catch { return t.skip('ffmpeg indisponível'); }
  const home = mkdtempSync(join(tmpdir(), 'samuel-vid-'));
  try {
    // "voz" injetada: 1,5 s de tom gerado pelo próprio ffmpeg (não depende do Piper)
    const { execFileSync } = await import('node:child_process');
    let n = 0;
    const synth = async () => {
      const wav = join(home, `tom${n++}.wav`);
      execFileSync(bins.ffmpeg, ['-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1.5', wav], { stdio: 'ignore' });
      return wav;
    };
    const r = await renderVideo({
      titulo: 'Teste de vídeo', subtitulo: 'sub', home, synth,
      cenas: [{ titulo: 'Um', texto: 'Primeira cena.', bullets: ['a', 'b'] }, { titulo: 'Dois', texto: 'Segunda cena.', bullets: ['c'] }],
    });
    assert.equal(r.sucesso, true);
    assert.equal(r.verificado, true);
    assert.equal(r.cenas, 3); // abertura + 2
    assert.ok(r.arquivo.startsWith(home), 'saiu do HOME de teste');
    const p = await probe(r.arquivo);
    assert.ok(p.video && p.audio, 'precisa ter vídeo E áudio');
    assert.ok(Math.abs(p.duracao - 3 * 2.1) < 1.0, 'duração ~ 3 × (1,5 + 0,6): ' + p.duracao);
    assert.ok(existsSync(r.legendas) && readFileSync(r.legendas, 'utf8').includes('Primeira cena.'));
    assert.ok(!existsSync(join(r.pasta, '_tmp')), 'temporários removidos');
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test('video: sintetizador que falha → erro honesto, sem arquivo final', { timeout: 60000 }, async (t) => {
  try { await findFfmpeg(); } catch { return t.skip('ffmpeg indisponível'); }
  const home = mkdtempSync(join(tmpdir(), 'samuel-vid-'));
  try {
    await assert.rejects(() => renderVideo({ titulo: 'Falha', home, synth: async () => null, cenas: [{ titulo: 'a', texto: 'Oi.' }] }), /síntese de voz falhou/);
    const mp4s = [];
    const walk = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) { const q = join(d, e.name); e.isDirectory() ? walk(q) : /.mp4$/.test(e.name) && mp4s.push(q); } };
    walk(home);
    assert.equal(mp4s.length, 0);
  } finally { rmSync(home, { recursive: true, force: true }); }
});
