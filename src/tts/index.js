/**
 * TTS — 3 vozes curadas para PT-BR
 *
 * jarvis  → edge-tts AntonioNeural       (online)
 * thalita → edge-tts ThalitaMultilingual (online)
 * samuel  → Coqui XTTS v2               (offline, voice cloning)
 * nativo  → pyttsx3                     (offline, leve, nativa do sistema)
 */

import { exec }                          from 'child_process';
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
  {
    id:          'jarvis',
    name:        'JARVIS',
    description: 'Masculino técnico e autoritário',
    engine:      'edge',
    gender:      'male',
    lang:        'PT-BR',
    online:      true,
    sample:      'Sistema inicializado. Aguardando instruções, senhor.',
  },
  {
    id:          'thalita',
    name:        'THALITA',
    description: 'Feminino ultra natural e expressivo',
    engine:      'edge',
    gender:      'female',
    lang:        'PT-BR',
    online:      true,
    sample:      'Olá! Sou a Thalita. Como posso te ajudar hoje?',
  },
  {
    id:          'samuel',
    name:        'SAMUEL',
    description: 'Qualidade humana real — XTTS v2 local',
    engine:      'xtts',
    gender:      'male',
    lang:        'PT-BR',
    online:      false,
    cloneable:   true,
    sample:      'Meu nome é Samuel. Fui criado para ser seu assistente pessoal.',
  },
  {
    id:          'nativo',
    name:        'NATIVO (Windows)',
    description: 'Voz offline leve embutida no Windows',
    engine:      'pyttsx3',
    gender:      'neutral',
    lang:        'PT-BR',
    online:      false,
    sample:      'Esta é a voz nativa do sistema, rodando sem internet.',
  },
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

export async function generateTTS(text, voice = null) {
  const id = (voice || process.env.TTS_VOICE || 'jarvis').toLowerCase();

  const clean = text
    .replace(/[\u{1F000}-\u{1FFFF}]/gu, '')
    .replace(/[\u{2600}-\u{27BF}]/gu,   '')
    .replace(/[\u{FE00}-\u{FEFF}]/gu,   '')
    .replace(/[#*`_~\[\]]/g, '')
    .replace(/https?:\/\/\S+/g, 'link')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 450);

  if (!clean) return null;

  const py = await findPython();
  if (!py) { console.warn('[TTS] Python não encontrado'); return null; }

  const isXTTS   = id === 'samuel';
  const isNativo = id === 'nativo';
  const ext      = (isXTTS || isNativo) ? '.wav' : '.mp3';
  const outFile  = join(TTS_DIR, `tts_${randomUUID()}${ext}`);
  const timeout  = isXTTS ? 120000 : 25000;

  if (!isXTTS && !isNativo && !(await edgeAvailable(py))) {
    console.warn('[TTS] edge-tts não instalado — pip install edge-tts');
    return null;
  }
  if (isNativo && !(await pyttsx3Available())) {
    console.warn('[TTS] pyttsx3 não instalado — pip install pyttsx3');
    return null;
  }

  const safeText  = clean.replace(/"/g, "'").replace(/\\/g, '\\\\');
  const safeVoice = id.replace(/"/g, '');
  const safeOut   = outFile.replace(/\\/g, '/');
  const cmd       = `${py} "${TTS_PY}" "${safeText}" "${safeVoice}" "${safeOut}"`;

  try {
    const { stdout } = await execAsync(cmd, { timeout });
    const okLine     = stdout.split('\n').find(l => l.startsWith('OK:'));
    const finalPath  = okLine ? okLine.slice(3).trim() : outFile;

    if (existsSync(finalPath)) {
      setTimeout(() => { try { unlinkSync(finalPath); } catch { /**/ } }, 3 * 60 * 1000);
      return finalPath;
    }
    return null;
  } catch (err) {
    console.error('[TTS] Erro:', err.message.split('\n')[0]);
    return null;
  }
}

// ─── API pública ──────────────────────────────────────

/** Lista as 3 vozes com status de disponibilidade. */
export async function listVoices() {
  const xtts     = await xttsAvailable();
  const pyttsx3  = await pyttsx3Available();
  const hasClone = cloneRefExists();

  return VOICE_CATALOG.map(v => ({
    ...v,
    available: v.engine === 'edge' ? true : (v.engine === 'xtts' ? xtts : pyttsx3),
    cloned:    v.cloneable ? hasClone : undefined,
    installHint: (!xtts && v.engine === 'xtts') ? 'pip install TTS' : 
                 (!pyttsx3 && v.engine === 'pyttsx3') ? 'pip install pyttsx3' : undefined,
  }));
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
