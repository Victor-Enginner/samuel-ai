/**
 * Tool: canal_dark_renderar_video
 * Renderiza um MP4 REAL a partir de um pacote canal-dark (cenas.json):
 *   1. Narra o texto de cada cena com o TTS local (Piper) do Samuel
 *   2. Gera 1 clipe por cena (gradiente animado estilo dark/mistério, 1080x1920, 30fps)
 *   3. Ajusta a narração para caber na duração da cena (atempo) e monta o áudio
 *   4. Concatena tudo e queima legendas .SRT recalculadas com as durações reais
 * Custo zero: 100% local (Piper + ffmpeg). Não depende de chave de API.
 */

import { existsSync, mkdirSync, writeFileSync, rmSync, readFileSync, readdirSync } from 'fs';
import { exec } from 'child_process';
import { join, resolve } from 'path';
import os from 'os';
import { promisify } from 'util';
import { generateTTS } from '../../tts/index.js';

const execAsync = promisify(exec);
const DEFAULT_BASE_DIR = join(os.homedir(), 'Videos', 'Samuel', 'canal-dark');
const FFMPEG = process.env.FFMPEG_PATH || 'ffmpeg';
const FFPROBE = process.env.FFPROBE_PATH || 'ffprobe';

// Paleta dark/mistério — pares [fundo escuro, acento] por cena
const PALETTE = [
  ['0x070b14', '0x14213d'],
  ['0x0a0f1e', '0x2b1b3d'],
  ['0x05080f', '0x1a3a2a'],
  ['0x0d0d17', '0x3d1b2b'],
  ['0x090d18', '0x1b2b4a'],
  ['0x0b0a12', '0x33261a'],
];

function todayStamp() {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export const schema = {
  name: 'canal_dark_renderar_video',
  description: 'Renderiza o MP4 final de um pacote canal-dark: converte cenas.json em vídeo vertical 1080x1920 com narração TTS local e legendas queimadas. 100% local, sem chave de API.',
  parameters: {
    type: 'object',
    properties: {
      pasta: {
        type: 'string',
        description: 'Caminho da pasta do pacote (a que tem cenas.json). Vazio = pacote mais recente de hoje em canal-dark.',
      },
      abrir_pasta: { type: 'boolean', description: 'Abrir a pasta do vídeo no Explorer ao terminar (padrão true).' },
      legendas: { type: 'boolean', description: 'Queimar legendas SRT no vídeo (padrão true).' },
    },
    required: [],
  },
};

async function runFFmpeg(args, label) {
  try {
    await execAsync(`"${FFMPEG}" -hide_banner -loglevel error ${args.join(' ')}`, { timeout: 180000, maxBuffer: 20 * 1024 * 1024 });
    return true;
  } catch (err) {
    const tail = String(err.stderr || err.message || '').trim().split('\n').slice(-3).join(' | ');
    throw new Error(`ffmpeg ${label}: ${tail}`);
  }
}

async function probeDuration(file) {
  try {
    const { stdout } = await execAsync(`"${FFPROBE}" -v error -show_entries format=duration -of default=nw=1:nk=1 "${file}"`, { timeout: 15000 });
    return Number(String(stdout).trim()) || 0;
  } catch { return 0; }
}

function formatSrtTime(totalSeconds) {
  const ms = Math.round((totalSeconds % 1) * 1000);
  const s = Math.floor(totalSeconds) % 60;
  const m = Math.floor(totalSeconds / 60) % 60;
  const h = Math.floor(totalSeconds / 3600);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

export async function execute(args = {}) {
  // ── Resolve a pasta do pacote ─────────────────────────────────────────────
  let baseDir = args.pasta ? resolve(String(args.pasta)) : null;
  if (!baseDir) {
    const prefix = todayStamp() + '_';
    const candidates = existsSync(DEFAULT_BASE_DIR)
      ? readdirSync(DEFAULT_BASE_DIR).filter(d => d.startsWith(prefix)).sort().reverse()
      : [];
    for (const c of candidates) {
      if (existsSync(join(DEFAULT_BASE_DIR, c, 'cenas.json'))) { baseDir = join(DEFAULT_BASE_DIR, c); break; }
    }
    if (!baseDir && candidates.length) baseDir = join(DEFAULT_BASE_DIR, candidates[0]);
  }
  if (!baseDir || !existsSync(join(baseDir, 'cenas.json'))) {
    throw new Error(`Pacote não encontrado: informe "pasta" (pasta com cenas.json). Procurei em ${baseDir || DEFAULT_BASE_DIR}.`);
  }

  const cenas = JSON.parse(readFileSync(join(baseDir, 'cenas.json'), 'utf8'));
  const scenes = Array.isArray(cenas.scenes) ? cenas.scenes : [];
  if (!scenes.length) throw new Error('cenas.json não tem scenes[]');

  const burn = args.legendas !== false;
  const workDir = join(baseDir, 'render');
  if (existsSync(workDir)) rmSync(workDir, { recursive: true, force: true });
  mkdirSync(workDir, { recursive: true });

  const log = [];
  const clips = []; // { file, dur, texto }

  // ── 1. Por cena: narração + clipe visual + mux ────────────────────────────
  for (let i = 0; i < scenes.length; i++) {
    const scene = scenes[i];
    const idx = String(i + 1).padStart(2, '0');
    const sceneDur = Math.max(2, Number(scene.duracao) || 5);
    const texto = String(scene.texto || scene.narracao || '').trim();

    // 1a. Narração Piper
    let wav = null;
    if (texto) {
      try {
        const p = await generateTTS(texto, process.env.TTS_VOICE || 'faber');
        if (p && existsSync(p)) wav = p;
      } catch (e) { log.push(`cena ${idx}: TTS falhou (${e.message}), cena muda sem voz`); }
    }

    // 1b. Clipe visual: gradiente animado + vinheta + grão
    const [c0, c1] = PALETTE[i % PALETTE.length];
    const visual = join(workDir, `cena_${idx}.mp4`);
    const visualArgs = [
      '-f', 'lavfi', '-i', `"gradients=s=1080x1920:c0=${c0}:c1=${c1}:d=${sceneDur}:speed=0.03:seed=${i + 7}"`,
    ];
    let audioArgs = [];
    // 1c. Áudio da cena: atempo para caber na duração, delay 200ms, silêncio no resto
    if (wav) {
      const audioDur = await probeDuration(wav);
      const target = Math.max(0.5, sceneDur - 0.3);
      let af = 'adelay=200|200,apad';
      if (audioDur > target) {
        const tempo = Math.min(1.5, Math.max(1.0, audioDur / target));
        af = `atempo=${tempo.toFixed(3)},` + af;
        log.push(`cena ${idx}: narração ${audioDur.toFixed(1)}s → acelerada ${tempo.toFixed(2)}x para ${sceneDur}s`);
      }
      audioArgs = ['-i', `"${wav}"`, '-map', '0:v:0', '-map', '1:a:0', '-af', `"${af}"`, '-c:a', 'aac', '-b:a', '128k'];
    } else {
      audioArgs = ['-f', 'lavfi', '-i', 'anullsrc=r=22050:cl=mono', '-map', '0:v:0', '-map', '1:a:0', '-c:a', 'aac', '-b:a', '64k'];
    }
    await runFFmpeg([
      ...visualArgs, ...audioArgs,
      '-t', String(sceneDur), '-r', '30',
      '-vf', '"vignette=PI/5,noise=alls=6:allf=t,format=yuv420p"',
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22',
      '-y', `"${visual}"`,
    ], `cena ${idx}`);

    const dur = await probeDuration(visual);
    clips.push({ file: visual, dur: dur || sceneDur, texto });
  }

  // ── 2. SRT recalculado com as durações reais dos clipes ───────────────────
  let srtRender = null;
  if (burn && clips.some(c => c.texto)) {
    let t = 0;
    const lines = [];
    clips.forEach((c, i) => {
      if (!c.texto) { t += c.dur; return; }
      lines.push(String(lines.length + 1));
      lines.push(`${formatSrtTime(t)} --> ${formatSrtTime(t + c.dur)}`);
      lines.push(c.texto.replace(/\r?\n/g, ' '));
      lines.push('');
      t += c.dur;
    });
    srtRender = join(workDir, 'legendas_render.srt');
    writeFileSync(srtRender, lines.join('\n'), 'utf8');
  }

  // ── 3. Concatena os clipes (mesmos parâmetros → -c copy) ──────────────────
  const concatList = join(workDir, 'list.txt');
  writeFileSync(concatList, clips.map(c => `file '${c.file.replace(/\\/g, '/')}'`).join('\n'), 'utf8');
  const concatenated = join(workDir, 'visual_concat.mp4');
  await runFFmpeg(['-f', 'concat', '-safe', '0', '-i', `"${concatList}"`, '-c', 'copy', '-y', `"${concatenated}"`], 'concatenação');

  // ── 4. Final: queima de legendas (re-encode do vídeo, áudio intacto) ──────
  const finalPath = join(baseDir, `video_final_${todayStamp()}.mp4`);
  if (srtRender) {
    const srtEsc = srtRender.replace(/\\/g, '/').replace(/:/g, '\\:');
    const subs = `subtitles='${srtEsc}':force_style='FontName=Arial,Fontsize=11,Bold=1,PrimaryColour=&H00FFFFFF,OutlineColour=&H00000000,Outline=2,Shadow=1,Alignment=2,MarginV=140'`;
    await runFFmpeg(['-i', `"${concatenated}"`, '-vf', `"${subs},format=yuv420p"`, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-c:a', 'copy', '-y', `"${finalPath}"`], 'legendas');
  } else {
    const { copyFileSync } = await import('fs');
    copyFileSync(concatenated, finalPath);
  }

  const totalDur = await probeDuration(finalPath);

  // ── 5. Abre a pasta ───────────────────────────────────────────────────────
  if (args.abrir_pasta !== false) {
    try { exec(`explorer "${baseDir}"`).unref?.(); } catch { /* ok */ }
  }

  return {
    ok: true,
    video: finalPath,
    duracao_total: `${(totalDur || clips.reduce((a, c) => a + c.dur, 0)).toFixed(1)}s`,
    cenas_renderizadas: clips.length,
    narracao: `${clips.filter(c => c.texto).length} cenas narradas (Piper local)`,
    legendas: srtRender ? 'queimadas no vídeo' : 'não aplicadas',
    log,
  };
}

export default { schema, execute };
