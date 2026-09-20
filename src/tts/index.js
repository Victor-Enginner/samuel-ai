/**
 * TTS — 3 vozes curadas para PT-BR
 *
 * jarvis  → edge-tts AntonioNeural       (online)
 * thalita → edge-tts ThalitaMultilingual (online)
 * samuel  → Coqui XTTS v2               (offline, voice cloning)
 * nativo  → pyttsx3                     (offline, leve, nativa do sistema)
 */

import { exec, spawn }                   from 'child_process';
import { promisify }                     from 'util';
import { existsSync, mkdirSync,
         unlinkSync, readdirSync,
         statSync, writeFileSync }        from 'fs';
import { join, dirname }                 from 'path';
import { fileURLToPath }                 from 'url';
import { randomUUID }                    from 'crypto';

const execAsync = promisify(exec);
const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT      = join(__dirname, '..', '..');
const TTS_DIR   = join(ROOT, 'data', 'tts');
const REF_DIR   = join(ROOT, 'data', 'voice_ref');
const TTS_PY    = join(__dirname, 'tts_generate.py');

if (!existsSync(TTS_DIR)) mkdirSync(TTS_DIR, { recursive: true });
if (!existsSync(REF_DIR)) mkdirSync(REF_DIR, { recursive: true });

// ─── Catálogo de vozes ────────────────────────────────
export const VOICE_CATALOG = [
  // ── PT-BR LOCAL — Piper ONNX (<1s em CPU, 100% offline) ──
  { id: 'faber',    name: 'FABER',    description: 'PT-BR · voz grave e clara · Piper local',      engine: 'piper', gender: 'male', lang: 'PT-BR', online: false, sample: 'Olá! Como posso te ajudar hoje?' },
  { id: 'cadu',     name: 'CADU',     description: 'PT-BR · voz natural e jovem · Piper local',    engine: 'piper', gender: 'male', lang: 'PT-BR', online: false, sample: 'Olá! Estou pronto para te ajudar.' },
  { id: 'jeff',     name: 'JEFF',     description: 'PT-BR · voz firme e profissional · Piper local', engine: 'piper', gender: 'male', lang: 'PT-BR', online: false, sample: 'Sistema pronto. Aguardando instruções.' },
  { id: 'edresson', name: 'EDRESSON', description: 'PT-BR · voz expressiva · Piper local',         engine: 'piper', gender: 'male', lang: 'PT-BR', online: false, sample: 'Olá! Em que posso te ajudar?' },
  // ── PT-BR ONLINE — edge-tts (backup, precisa de internet) ──
  { id: 'jarvis',   name: 'JARVIS',   description: 'PT-BR · Microsoft Antonio Neural · online',    engine: 'edge',  gender: 'male', lang: 'PT-BR', online: true,  sample: 'Sistema inicializado. Aguardando instruções, senhor.' },
];

// ─── Python helpers ───────────────────────────────────
let _python = null;
async function findPython() {
  if (_python) return _python;
  for (const cmd of ['py', 'python', 'python3']) {
    try { await execAsync(`${cmd} --version`); _python = cmd; return cmd; } catch { /**/ }
  }
  return null;
}

let _edgeOk = null;
async function edgeAvailable(py) {
  if (_edgeOk !== null) return _edgeOk;
  try { await execAsync(`${py} -c "import edge_tts"`); _edgeOk = true; }
  catch { _edgeOk = false; }
  return _edgeOk;
}

// ─── Daemon TTS (processo Python persistente) ─────────
const TTS_DAEMON_PY    = join(__dirname, 'tts_daemon.py');
const TTS_IDLE_TTL_MS  = 10 * 60 * 1000;   // descarrega após 10 min de inatividade
let _daemon       = null;   // processo filho
let _daemonReady  = false;  // recebeu "READY"
let _daemonQueue  = [];     // fila de { resolve, reject, id }
let _daemonBuf    = '';     // buffer de stdout
let _daemonIdleTimer = null;

function _resetIdleTimer() {
  if (_daemonIdleTimer) clearTimeout(_daemonIdleTimer);
  _daemonIdleTimer = setTimeout(() => {
    if (_daemon && _daemonQueue.length === 0) {
      console.log('[TTS] idle 10min — descarregando daemon para liberar RAM');
      try { _daemon.stdin.end(); _daemon.kill('SIGTERM'); } catch { /* ok */ }
      _daemon      = null;
      _daemonReady = false;
    }
    _daemonIdleTimer = null;
  }, TTS_IDLE_TTL_MS);
}

function _startDaemon(py) {
  if (_daemon) return;
  _daemon = spawn(py, [TTS_DAEMON_PY], {
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' },
  });
  _daemon.stdout.setEncoding('utf8');
  _daemon.stdout.on('data', chunk => {
    _daemonBuf += chunk;
    const lines = _daemonBuf.split('\n');
    _daemonBuf  = lines.pop();
    for (const line of lines) {
      const l = line.trim();
      if (!l) continue;
      if (l === 'READY') { _daemonReady = true; continue; }
      if (l.startsWith('INFO:')) { console.log('[TTS daemon]', l.slice(5)); continue; }
      const pending = _daemonQueue.shift();
      if (!pending) continue;
      if (l.startsWith('OK:'))  pending.resolve(l.slice(3).trim());
      else                      pending.reject(new Error(l.slice(4).trim()));
    }
  });
  _daemon.stderr.on('data', d => console.warn('[TTS daemon]', d.toString().slice(0, 120)));
  _daemon.on('close', () => {
    _daemon      = null;
    _daemonReady = false;
    // rejeita qualquer request pendente
    for (const p of _daemonQueue) p.reject(new Error('TTS daemon encerrou'));
    _daemonQueue = [];
  });
}

// Pré-aquece o daemon no boot (carrega o modelo Piper) para a 1ª fala já sair rápida.
export async function warmupTTS() {
  const py = await findPython();
  if (!py) return;
  if (!_daemon) _startDaemon(py);
  console.log('[TTS] daemon iniciando + pré-aquecendo modelo de voz…');
}

async function _daemonSynth(text, voice, outFile) {
  const py = await findPython();
  if (!py) throw new Error('Python não encontrado');

  if (!_daemon) _startDaemon(py);

  // Aguarda READY (até 30s — boot frio pós-reboot pode demorar mais)
  if (!_daemonReady) {
    await new Promise((res, rej) => {
      const t = setTimeout(() => rej(new Error('Daemon timeout')), 30000);
      const check = setInterval(() => {
        if (_daemonReady) { clearInterval(check); clearTimeout(t); res(); }
      }, 20);
    });
  }

  _resetIdleTimer(); // reinicia o temporizador de inatividade

  return new Promise((resolve, reject) => {
    _daemonQueue.push({ resolve, reject });
    const req = JSON.stringify({ text, voice, output: outFile.replace(/\\/g, '/') });
    _daemon.stdin.write(req + '\n');
  });
}

let _xttsOk = null;
export async function xttsAvailable() {
  if (_xttsOk !== null) return _xttsOk;
  const py = await findPython();
  if (!py) { _xttsOk = false; return false; }
  try { await execAsync(`${py} -c "import TTS"`); _xttsOk = true; }
  catch { _xttsOk = false; }
  return _xttsOk;
}

export function cloneRefExists() {
  return existsSync(join(REF_DIR, 'samuel_ref.wav'));
}

let _pyttsx3Ok = null;
export async function pyttsx3Available() {
  if (_pyttsx3Ok !== null) return _pyttsx3Ok;
  const py = await findPython();
  if (!py) { _pyttsx3Ok = false; return false; }
  try { await execAsync(`${py} -c "import pyttsx3"`); _pyttsx3Ok = true; }
  catch { _pyttsx3Ok = false; }
  return _pyttsx3Ok;
}

// ─── Geração de áudio ─────────────────────────────────

// ─── Limpeza e normalização de texto para TTS PT-BR ──────────────────────────

export function cleanTextForTTS(text) {
  return text
    // ── emojis ──────────────────────────────────────────────────────────────
    .replace(/[\u{1F000}-\u{1FFFF}]/gu, '')
    .replace(/[\u{2600}-\u{27BF}]/gu,   '')
    .replace(/[\u{FE00}-\u{FEFF}]/gu,   '')
    .replace(/[\u{2700}-\u{27BF}]/gu,   '')

    // ── blocos de código ─────────────────────────────────────────────────────
    .replace(/```[\s\S]*?```/g, 'código omitido.')
    .replace(/`[^`\n]+`/g, '')

    // ── markdown estrutural ──────────────────────────────────────────────────
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/\*(.+?)\*/g,     '$1')
    .replace(/__(.+?)__/g,     '$1')
    .replace(/_(.+?)_/g,       '$1')
    .replace(/#{1,6}\s+/gm,    '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/^\s*\d+\.\s+/gm, '')
    .replace(/\[(.+?)\]\(.+?\)/g, '$1')  // links markdown → só o texto

    // ── URLs ─────────────────────────────────────────────────────────────────
    .replace(/https?:\/\/\S+/g, '')

    // ── símbolos monetários e unidades ───────────────────────────────────────
    .replace(/R\$\s?(\d)/g,   '$1 reais')
    .replace(/\$\s?(\d)/g,    '$1 dólares')
    .replace(/€\s?(\d)/g,     '$1 euros')
    .replace(/(\d)\s?%/g,     '$1 por cento')
    .replace(/(\d)\s?°C/g,    '$1 graus Celsius')
    .replace(/(\d)\s?°F/g,    '$1 graus Fahrenheit')
    .replace(/(\d)\s?°/g,     '$1 graus')
    .replace(/nº\s?/g,        'número ')
    .replace(/Nº\s?/g,        'número ')
    .replace(/n°\s?/g,        'número ')
    .replace(/§\s?/g,         'parágrafo ')

    // ── traços e hífens usados como separadores ───────────────────────────────
    // em dash e en dash viram pausa (vírgula), hífen simples entre palavras permanece
    .replace(/\s[—–]\s/g, ', ')
    .replace(/[—–]/g,     ', ')
    // hífen no início de linha (item de lista) → já tratado acima
    // hífen entre duas palavras (ex: "bem-vindo") → mantém
    // hífen como separador numérico (ex: "10-20") → vira "a"
    .replace(/(\d)\s*-\s*(\d)/g, '$1 a $2')

    // ── parênteses e colchetes ────────────────────────────────────────────────
    // conteúdo entre parênteses em maiúscula (siglas) → lê o conteúdo
    // conteúdo pequeno → vira pausa com vírgula
    .replace(/\(([^)]{1,40})\)/g, (_, c) => c.trim() ? `, ${c.trim()},` : '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/\{[^}]*\}/g,  '')

    // ── abreviações PT-BR comuns ──────────────────────────────────────────────
    .replace(/\betc\.\b/gi,   'et cetera')
    .replace(/\bex\.\b/gi,    'por exemplo')
    .replace(/\bp\.ex\.\b/gi, 'por exemplo')
    .replace(/\bobs\.\b/gi,   'observação')
    .replace(/\bvs?\.\b/gi,   'versus')
    .replace(/\bdr\.\b/gi,    'doutor')
    .replace(/\bdra\.\b/gi,   'doutora')
    .replace(/\bsr\.\b/gi,    'senhor')
    .replace(/\bsra\.\b/gi,   'senhora')
    .replace(/\bprof\.\b/gi,  'professor')
    .replace(/\bapr[ox]+\.\b/gi, 'aproximadamente')

    // ── símbolos soltos que o TTS não deve pronunciar ────────────────────────
    .replace(/[#@^~`|\\<>{}[\]]/g, '')
    .replace(/[+*=]/g, ' ')
    .replace(/\//g,    ' ')
    .replace(/&/g,     'e')

    // ── pontuação repetida ────────────────────────────────────────────────────
    .replace(/[!?]{2,}/g,  '!')
    .replace(/\.{2,}/g,    '.')     // reticências → ponto simples (pausa natural)
    .replace(/,{2,}/g,     ',')

    // ── espaçamento e finalização ─────────────────────────────────────────────
    .replace(/([.!?])\s*/g, '$1 ')  // espaço após fim de frase (prosódia Piper)
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 600);
}

// ─── Cache de síntese (hash de texto+voz → arquivo) ─────────────────────────
// Frases repetidas ("Tarefa concluída", saudações, confirmações) voltam a 0ms.
import { createHash } from 'crypto';
const _ttsCache = new Map();      // cacheKey → path do wav existente
const TTS_CACHE_MAX = 128;        // LRU simples

export async function generateTTS(text, voice = null) {
  const id    = (voice || process.env.TTS_VOICE || 'faber').toLowerCase();
  const clean = cleanTextForTTS(text);

  if (!clean) return null;

  // Cache hit: mesmo texto + mesma voz → reaproveita o arquivo já sintetizado
  const cacheKey = createHash('sha1').update(`${id}::${clean}`).digest('hex');
  const cached   = _ttsCache.get(cacheKey);
  if (cached && existsSync(cached)) {
    // re-agenda a limpeza (o arquivo continua "em uso")
    setTimeout(() => { try { unlinkSync(cached); } catch { /**/ } }, 3 * 60 * 1000);
    return cached;
  }

  const isPiper = ['faber','cadu','jeff','edresson'].includes(id);
  const ext     = isPiper ? '.wav' : '.mp3';
  const outFile = join(TTS_DIR, `tts_${randomUUID()}${ext}`);

  const py = await findPython();
  if (!py) { console.warn('[TTS] Python não encontrado'); return null; }

  console.log(`[TTS] ${id} → "${clean.slice(0, 80)}${clean.length > 80 ? '…' : ''}"`);

  // ── CAMINHO RÁPIDO: daemon persistente ──────────────────────────────────────
  // Mantém o modelo Piper QUENTE na RAM → sem recarregar a cada frase (voz rápida).
  // O texto vai por stdin JSON (UTF-8), então também evita a corrupção CP1252 do argv.
  try {
    const finalPath = await _daemonSynth(clean, id, outFile);
    if (finalPath && existsSync(finalPath)) {
      _ttsCache.set(cacheKey, finalPath);
      if (_ttsCache.size > TTS_CACHE_MAX) _ttsCache.delete(_ttsCache.keys().next().value);
      setTimeout(() => { try { unlinkSync(finalPath); } catch { /**/ } }, 3 * 60 * 1000);
      return finalPath;
    }
  } catch (err) {
    console.warn('[TTS] daemon falhou, usando fallback por spawn:', err.message?.slice(0, 100));
  }

  // ── FALLBACK (só Piper): spawn por chamada — mais lento, mas robusto ─────────
  if (isPiper) {
    const txtFile = join(TTS_DIR, `tts_in_${randomUUID()}.txt`);
    writeFileSync(txtFile, clean, { encoding: 'utf8' });
    const { execFileAsync } = await import('child_process').then(m => ({ execFileAsync: promisify(m.execFile) }));
    try {
      const { stdout } = await execFileAsync(
        py,
        [TTS_PY, '--file', txtFile, '--voice', id, '--output', outFile.replace(/\\/g, '/')],
        { timeout: 30000, env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' } }
      );
      const okLine = stdout.split('\n').find(l => l.startsWith('OK:'));
      const finalPath = okLine ? okLine.slice(3).trim() : outFile;
      if (existsSync(finalPath)) {
        setTimeout(() => { try { unlinkSync(finalPath); } catch { /**/ } }, 3 * 60 * 1000);
        return finalPath;
      }
    } catch (err) {
      console.error('[TTS] Piper erro:', err.stderr?.trim()?.slice(0, 200) || err.message);
    } finally {
      try { unlinkSync(txtFile); } catch { /**/ }
    }
  }
  return null;
}

// ─── API pública ──────────────────────────────────────

export async function listVoices() {
  const PIPER_DIR = join(ROOT, 'data', 'piper');
  return VOICE_CATALOG.map(v => {
    const modelExists = v.engine === 'piper'
      ? existsSync(join(PIPER_DIR, `${v.id === 'faber' ? 'pt_BR-faber-medium' : v.id === 'cadu' ? 'pt_BR-cadu-medium' : v.id === 'jeff' ? 'pt_BR-jeff-medium' : 'pt_BR-edresson-low'}.onnx`))
      : true;
    return {
      ...v,
      available: modelExists,
      installHint: (!modelExists && v.engine === 'piper') ? 'Modelo não encontrado em data/piper/' : undefined,
    };
  });
}

/** Remove arquivos velhos do cache. */
export function cleanupTTS() {
  try {
    const now = Date.now();
    for (const f of readdirSync(TTS_DIR)) {
      const fp  = join(TTS_DIR, f);
      const age = now - statSync(fp).mtimeMs;
      if (age > 5 * 60 * 1000) try { unlinkSync(fp); } catch { /**/ }
    }
  } catch { /**/ }
}

/** Salva arquivo de referência para voice cloning. */
export function saveCloneRef(buffer) {
  const dest = join(REF_DIR, 'samuel_ref.wav');
  writeFileSync(dest, buffer);
  _xttsOk = null; // reset cache
  return dest;
}
