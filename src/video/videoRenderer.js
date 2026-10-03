/**
 * videoRenderer — gera um vídeo MP4 REAL e verificado: slides (Pillow) + narração (Piper via generateTTS) + ffmpeg.
 * Nada aqui "declara" sucesso: o resultado só diz `verificado: true` depois de o ffprobe confirmar trilha de vídeo,
 * trilha de áudio e duração coerente no arquivo final.
 *
 * Lição da conversa de 2026-09-20: o Samuel disse "vídeo criado em Pictures" quando só existia um pacote de texto.
 * Por isso este módulo devolve fatos medidos (caminho, duração, tamanho), nunca prosa.
 */
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, copyFileSync, writeFileSync, statSync, rmSync } from 'node:fs';
import { join, dirname, resolve, sep } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirMidia, dentroDePermitida } from '../system/storage.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const SLIDES_PY = join(HERE, 'render_slides.py');

const run = (cmd, args, { input, timeout = 120_000 } = {}) =>
  new Promise((res, rej) => {
    const p = execFile(cmd, args, { windowsHide: true, timeout, maxBuffer: 32 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) return rej(new Error(`${cmd} falhou: ${(stderr || err.message).toString().slice(-600)}`));
      res({ stdout: stdout.toString(), stderr: stderr.toString() });
    });
    if (input != null) p.stdin.end(input);
  });

// ── descoberta de ferramentas ─────────────────────────────────────────────────────
let _bins = null;
export async function findFfmpeg() {
  if (_bins) return _bins;
  const cands = [];
  if (process.env.FFMPEG_PATH) cands.push(process.env.FFMPEG_PATH);
  try {
    const { stdout } = await run('where', ['ffmpeg'], { timeout: 8000 });
    cands.push(...stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean));
  } catch { /* não está no PATH */ }
  const wg = join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Packages');
  if (existsSync(wg)) {
    for (const pkg of readdirSync(wg).filter((d) => /ffmpeg/i.test(d))) {
      const base = join(wg, pkg);
      for (const sub of readdirSync(base)) cands.push(join(base, sub, 'bin', 'ffmpeg.exe'));
    }
  }
  cands.push(join(HERE, '..', '..', '..', 'youtube-automation-agent', 'node_modules', 'ffmpeg-static', 'ffmpeg.exe'));
  for (const c of cands) {
    if (!c || !existsSync(c)) continue;
    const probe = join(dirname(c), process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe');
    if (existsSync(probe)) return (_bins = { ffmpeg: c, ffprobe: probe });
  }
  throw new Error('ffmpeg/ffprobe não encontrados (defina FFMPEG_PATH ou instale: winget install Gyan.FFmpeg)');
}

async function findPython() {
  for (const cmd of ['py', 'python', 'python3']) {
    try { await run(cmd, ['--version'], { timeout: 8000 }); return cmd; } catch { /* próximo */ }
  }
  throw new Error('Python não encontrado (necessário para desenhar os slides)');
}

export async function probe(file) {
  const { ffprobe } = await findFfmpeg();
  const { stdout } = await run(ffprobe, ['-v', 'error', '-show_entries', 'format=duration,size:stream=codec_type,codec_name,width,height', '-of', 'json', file], { timeout: 30_000 });
  const j = JSON.parse(stdout);
  const streams = j.streams || [];
  const v = streams.find((s) => s.codec_type === 'video');
  const a = streams.find((s) => s.codec_type === 'audio');
  return { duracao: Number(j.format?.duration || 0), bytes: Number(j.format?.size || 0), video: v ? { codec: v.codec_name, w: v.width, h: v.height } : null, audio: a ? { codec: a.codec_name } : null };
}

// ── utilidades puras (testáveis) ──────────────────────────────────────────────────
export const slugify = (s) =>
  String(s || 'video').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'video';

const ts = (sec) => {
  const ms = Math.round(sec * 1000);
  const p = (n, l = 2) => String(n).padStart(l, '0');
  return `${p(Math.floor(ms / 3_600_000))}:${p(Math.floor(ms / 60_000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
};

/** SRT: cada cena é dividida em frases; o tempo da cena é repartido proporcional ao tamanho de cada frase. */
export function buildSrt(scenes) {
  let t = 0, n = 1, out = '';
  for (const sc of scenes) {
    const sentences = String(sc.texto).split(/(?<=[.!?…])\s+/).map((x) => x.trim()).filter(Boolean);
    const total = sentences.reduce((a, s) => a + s.length, 0) || 1;
    let cur = t;
    for (const s of sentences) {
      const d = (s.length / total) * sc.duracao;
      out += `${n++}\n${ts(cur)} --> ${ts(cur + d)}\n${s}\n\n`;
      cur += d;
    }
    t += sc.duracao + (sc.pausa || 0);
  }
  return out;
}

/** Pasta de saída: SEMPRE dentro do HOME do usuário; nunca reaproveita (e portanto nunca sobrescreve) uma pasta existente. */
export function resolveOutDir(saidaDir, titulo, home = homedir()) {
  // pasta de mídia configurável (SAMUEL_MEDIA_DIR, ex.: no disco D:) além do HOME; nunca raiz de drive nem fora dessas áreas
  const base = saidaDir ? resolve(saidaDir) : join(dirMidia({ home }), 'videos');
  const homeR = resolve(home);
  if (base !== homeR && !dentroDePermitida(base, { home })) throw new Error(`saída fora do HOME (ou das pastas configuradas) não é permitida: ${base}`);
  if (base === homeR) throw new Error('escolha uma subpasta (não a raiz do HOME)');
  const day = new Date().toISOString().slice(0, 10);
  let dir = saidaDir ? base : join(base, `${day}_${slugify(titulo)}`);
  for (let i = 2; existsSync(dir); i++) dir = `${saidaDir ? base : join(base, `${day}_${slugify(titulo)}`)}_${i}`;
  return dir;
}

export function validateScenes(cenas) {
  if (!Array.isArray(cenas) || cenas.length < 1) throw new Error('informe ao menos 1 cena');
  if (cenas.length > 30) throw new Error('máximo de 30 cenas por vídeo');
  return cenas.map((c, i) => {
    const texto = String(c?.texto ?? '').replace(/\s+/g, ' ').trim();
    if (!texto) throw new Error(`cena ${i + 1} sem texto de narração`);
    if (texto.length > 1200) throw new Error(`cena ${i + 1} tem ${texto.length} caracteres (máx. 1200) — divida em duas`);
    return { titulo: String(c.titulo || `Cena ${i + 1}`).slice(0, 120), texto, bullets: (c.bullets || []).map((b) => String(b).slice(0, 220)).slice(0, 6) };
  });
}

// ── render ───────────────────────────────────────────────────────────────────────
/**
 * @param {object} o
 * @param {string} o.titulo
 * @param {string} [o.subtitulo]
 * @param {Array<{titulo:string,texto:string,bullets?:string[]}>} o.cenas
 * @param {string} [o.voz]  faber|cadu|jeff|edresson
 * @param {string} [o.saidaDir]
 * @param {(texto:string, voz:string)=>Promise<string|null>} [o.synth]  injetável (testes)
 * @param {(msg:string)=>void} [o.onProgress]
 */
export async function renderVideo({ titulo, subtitulo = '', cenas, voz, saidaDir, synth, marca = 'Samuel AI', largura = 1280, altura = 720, home, onProgress = () => {} }) {
  const scenes = validateScenes(cenas);
  const { ffmpeg } = await findFfmpeg();
  const py = await findPython();
  const doSynth = synth || (async (t, v) => (await import('../tts/index.js')).generateTTS(t, v));
  const vozId = voz || process.env.TTS_VOICE || 'faber';

  const dir = resolveOutDir(saidaDir, titulo, home);
  const slidesDir = join(dir, 'slides');
  const audioDir = join(dir, 'audio');
  const workDir = join(dir, '_tmp');
  for (const d of [slidesDir, audioDir, workDir]) mkdirSync(d, { recursive: true });

  try {
    // 1) slides: abertura + uma por cena
    onProgress('desenhando slides');
    const slides = [{ kind: 'title', title: titulo, subtitle: subtitulo }, ...scenes.map((s) => ({ kind: 'content', title: s.titulo, bullets: s.bullets }))];
    const { stdout } = await run(py, [SLIDES_PY], { input: JSON.stringify({ outDir: slidesDir, width: largura, height: altura, brand: marca, slides }), timeout: 60_000 });
    const pngs = JSON.parse(stdout).files;
    if (pngs.length !== slides.length || !pngs.every(existsSync)) throw new Error('falha ao gerar os slides');

    // 2) narração por cena (a abertura fala o título)
    const narr = [{ titulo, texto: `${titulo}. ${subtitulo}`.trim() }, ...scenes];
    const clips = [];
    const timeline = [];
    for (let i = 0; i < narr.length; i++) {
      onProgress(`narrando cena ${i + 1}/${narr.length}`);
      const tmp = await doSynth(narr[i].texto, vozId);
      if (!tmp || !existsSync(tmp)) throw new Error(`a síntese de voz falhou na cena ${i + 1} (voz ${vozId})`);
      const wav = join(audioDir, `cena_${String(i + 1).padStart(2, '0')}${tmp.slice(tmp.lastIndexOf('.'))}`);
      copyFileSync(tmp, wav); // o cache do TTS apaga o arquivo em 3 min
      const dur = (await probe(wav)).duracao;
      if (!(dur > 0.3)) throw new Error(`áudio da cena ${i + 1} vazio ou inválido`);

      // 3) clipe da cena: imagem parada + áudio (+0,6 s de respiro no fim)
      onProgress(`montando cena ${i + 1}/${narr.length}`);
      const pausa = 0.6;
      const clip = join(workDir, `clip_${String(i + 1).padStart(2, '0')}.mp4`);
      await run(ffmpeg, [
        '-y', '-loop', '1', '-framerate', '25', '-i', pngs[i], '-i', wav,
        '-vf', `scale=${largura}:${altura},format=yuv420p`,
        '-c:v', 'libx264', '-tune', 'stillimage', '-preset', 'veryfast', '-crf', '23', '-r', '25',
        '-af', `apad=pad_dur=${pausa}`, '-c:a', 'aac', '-b:a', '160k', '-ar', '44100', '-ac', '2',
        '-t', (dur + pausa).toFixed(3), '-movflags', '+faststart', clip,
      ], { timeout: 180_000 });
      clips.push(clip);
      timeline.push({ ...narr[i], duracao: dur, pausa });
    }

    // 4) concatena
    onProgress('unindo cenas');
    const list = join(workDir, 'lista.txt');
    writeFileSync(list, clips.map((c) => `file '${c.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n'), 'utf8');
    const final = join(dir, `${slugify(titulo)}.mp4`);
    await run(ffmpeg, ['-y', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', '-movflags', '+faststart', final], { timeout: 180_000 });

    // 5) legendas
    const srt = join(dir, `${slugify(titulo)}.srt`);
    writeFileSync(srt, buildSrt(timeline), 'utf8');

    // 6) VERIFICAÇÃO do que foi realmente gravado
    const p = await probe(final);
    const esperado = timeline.reduce((a, s) => a + s.duracao + s.pausa, 0);
    const problemas = [];
    if (!p.video) problemas.push('sem trilha de vídeo');
    if (!p.audio) problemas.push('sem trilha de áudio');
    if (p.bytes < 10_000) problemas.push(`arquivo pequeno demais (${p.bytes} B)`);
    if (Math.abs(p.duracao - esperado) > 1.5) problemas.push(`duração ${p.duracao.toFixed(1)} s ≠ esperado ${esperado.toFixed(1)} s`);
    if (problemas.length) throw new Error('verificação do vídeo final falhou: ' + problemas.join('; '));

    return {
      sucesso: true,
      verificado: true,
      arquivo: final,
      legendas: srt,
      pasta: dir,
      duracao_s: +p.duracao.toFixed(1),
      tamanho_mb: +(p.bytes / 1048576).toFixed(2),
      resolucao: `${p.video.w}x${p.video.h}`,
      codecs: { video: p.video.codec, audio: p.audio.codec },
      cenas: timeline.length,
      voz: vozId,
    };
  } finally {
    try { rmSync(workDir, { recursive: true, force: true }); } catch { /* temporários */ }
  }
}

export const _internals = { ts, statSync };
