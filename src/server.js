/**
 * Samuel AI — Servidor Principal
 * HTTP (5070) + HTTPS (5443) + WebSocket + TTS Neural
 */

import http          from 'http';
import https         from 'https';
import { exec, spawn } from 'child_process';
import { promisify } from 'util';
import { WebSocketServer }              from 'ws';
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'fs';
import { fileURLToPath }                from 'url';
import { dirname, join, extname }       from 'path';
import { loadEnv }                      from './utils/env.js';
import { getCert }                      from './utils/cert.js';
import { initMemory, facts, settings, history, sessions, getDb } from './memory/index.js';
import { loadTools }                    from './tools/loader.js';
import { runPipeline }                  from './pipeline/index.js';
import { generateTTS, listVoices, saveCloneRef, xttsAvailable, cloneRefExists, warmupTTS } from './tts/index.js';
import {
  checkOllamaHealth,
  getLatencyHistory,
  getModelStats,
  getOllamaStatus,
  getProfileStats,
  getRouterStats,
  listProviders,
  loadModelStats,
  warmupOllama,
  onRouterEvent,
} from './llm/router.js';
import { validateEnv } from './utils/envCheck.js';
import {
  getAllProfiles, setProfile, deleteProfile,
  listAliases, setAlias, deleteAlias,
  getAllRoutines, setRoutine, deleteRoutine,
} from './pipeline/userMacros.js';
import { initLogger, logger, getRecentLogs, getAlerts, scanProcesses } from './monitor/logger.js';
import { initLearning, getInsights, getDailySummary, predictNextTool } from './learning/index.js';
import { listPendingSkills, approvePendingSkill, rejectPendingSkill } from './learning/skillCompiler.js';
import { initProactive, getProactiveLog }   from './proactive/scheduler.js';
import { triggerSessionSummary }            from './pipeline/summarize.js';
import { initCache, getCacheStats }         from './pipeline/responseCache.js';
import { collectSystemDiagnostic }          from './system/diagnostic.js';
import { getWorkingMemorySnapshot, isValidSessionId } from './system/workingMemory.js';
import { getLatestRunAudit, getRunAudit, listRunAudits, summarizeRunAudit } from './system/runAudit.js';
import { buildVoiceStatus, createVoiceRunState, voiceForEvent } from './system/voiceControl.js';
import { clearSessionMode, modeStatus, setSessionMode } from './system/operationModes.js';
import { buildToolCatalog }                 from './tools/catalog.js';
import { isRunning as wakeWordRunning, setWakeWordBroadcast, startWakeWord, stopWakeWord } from './voice/wakeword_manager.js';

const execAsync = promisify(exec);

// ─── Setup ────────────────────────────────────────────
loadEnv();
validateEnv(); // valida o .env e avisa sobre formatos estranhos (não aborta)
const __dirname  = dirname(fileURLToPath(import.meta.url));
const ROOT            = join(__dirname, '..');
const PUBLIC          = join(ROOT, 'public');
const PYTHON_SKILLS   = join(__dirname, 'tools', 'python-skills');
const USER_TOOLS      = join(__dirname, 'tools', 'user-tools');
const HTTP_PORT  = Number(process.env.PORT)       || 5070;
const HTTPS_PORT = Number(process.env.HTTPS_PORT) || 5443;
const NAME       = process.env.ASSISTANT_NAME     || 'Samuel';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css':  'text/css',
  '.js':   'application/javascript',
  '.json': 'application/json',
  '.mp3':  'audio/mpeg',
  '.png':  'image/png',
  '.ico':  'image/x-icon',
};

function makeSessionId() {
  return `s_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function normalizeSessionId(value) {
  const id = String(value || '').trim();
  return /^s_[a-zA-Z0-9_-]{6,80}$/.test(id) ? id : makeSessionId();
}

// ─── Inicializa serviços ───────────────────────────────
await initMemory();
console.log('🧠 Memória inicializada.');

// Broadcast global para alertas do logger (preenchido após criação do WS)
let _globalBroadcast = null;
initLogger(getDb(), (msg) => { if (_globalBroadcast) _globalBroadcast(msg); });
initLearning(getDb());
initCache(getDb());
loadModelStats();
// Proactive init adiado para após o WS estar pronto (precisa do broadcast)
logger.info('server', 'Samuel AI iniciando...');

const tools = await loadTools();
logger.info('server', `${tools.length} tools carregadas`);

// ─── Microfone — helpers Python ───────────────────────
async function listMics() {
  try {
    const cmd = `py -c "import sounddevice as sd, json; d=sd.query_devices(); mics=[{'id':i,'name':x['name'],'channels':x['max_input_channels']} for i,x in enumerate(d) if x['max_input_channels']>0]; print(json.dumps({'mics':mics,'default':int(sd.default.device[0])}))"`;
    const { stdout } = await execAsync(cmd, { timeout: 8000 });
    return JSON.parse(stdout.trim());
  } catch (err) {
    return { error: err.message, mics: [], default: -1 };
  }
}

async function calibrateMic(duration = 3, device = -1) {
  const scriptPath = join(ROOT, 'src', 'mic', 'calibrate.py');
  try {
    const { stdout } = await execAsync(
      `py "${scriptPath}" ${duration} ${device}`,
      { timeout: (duration + 8) * 1000 }
    );
    return JSON.parse(stdout.trim());
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

// ─── Handler HTTP ──────────────────────────────────────
async function requestHandler(req, res) {
  const urlObj = new URL(req.url, `http://localhost`);
  const path   = urlObj.pathname;

  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }

  // Health
  if (path === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok', name: NAME, version: '1.0.0', tools: tools.length, providers: listProviders() }));
    return;
  }

  // Linha de vida do sistema: servidor, LLMs, Ollama, memoria, voz e tools
  if (path === '/api/system/diagnostic') {
    const report = await collectSystemDiagnostic({ tools });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(report));
    return;
  }

  if (path === '/api/tools/catalog') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(buildToolCatalog(tools)));
    return;
  }

  if (path === '/api/modes') {
    const sessionId = urlObj.searchParams.get('sessionId') || 'default';
    if (req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(modeStatus(sessionId)));
      return;
    }
    if (req.method === 'POST') {
      let body = '';
      req.on('data', c => body += c);
      req.on('end', () => {
        try {
          const { mode, acao } = JSON.parse(body || '{}');
          const active = acao === 'sair' ? clearSessionMode(sessionId) : setSessionMode(sessionId, mode);
          if (!active) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: false, error: 'Modo inválido.' }));
            return;
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true, ...modeStatus(sessionId) }));
        } catch {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, error: 'JSON inválido.' }));
        }
      });
      return;
    }
  }

  if (path === '/api/voice/status') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(buildVoiceStatus({ wakeWordRunning: wakeWordRunning() })));
    return;
  }

  if (path === '/api/wakeword') {
    if (req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ running: wakeWordRunning() }));
      return;
    }
    if (req.method === 'POST') {
      if (_globalBroadcast) _globalBroadcast({ type: 'wakeword', detected: true, message: 'Wake word detectada.' });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, running: wakeWordRunning() }));
      return;
    }
  }

  if (path === '/api/wakeword/start' && req.method === 'POST') {
    startWakeWord(HTTP_PORT);
    res.writeHead(202, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, running: wakeWordRunning(), message: 'Wake word solicitada.' }));
    return;
  }

  if (path === '/api/wakeword/stop' && req.method === 'POST') {
    stopWakeWord();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, running: wakeWordRunning() }));
    return;
  }

  // Snapshot da memoria de trabalho da sessao atual
  if (path === '/api/sessions/current' && req.method === 'GET') {
    const id = String(urlObj.searchParams.get('sessionId') || '').trim();
    if (!isValidSessionId(id)) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: 'sessionId inválido.' }));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(getWorkingMemorySnapshot(id)));
    return;
  }

  // Providers ativos
  if (path === '/api/providers') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(getRouterStats()));
    return;
  }

  // Macros: perfis de comando + aliases aprendidos (aba MACROS do dashboard)
  if (path === '/api/macros') {
    if (req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ profiles: getAllProfiles(), aliases: listAliases(), routines: getAllRoutines() }));
      return;
    }
    if (req.method === 'POST') {
      let body = '';
      req.on('data', c => body += c);
      req.on('end', () => {
        try {
          const { kind, name, value } = JSON.parse(body || '{}');
          if (!name || !value || !value.trim()) { res.writeHead(400, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: 'name e value são obrigatórios.' })); return; }
          if (kind === 'profile')      setProfile(name, value);
          else if (kind === 'alias')   setAlias(name, value);
          else if (kind === 'routine') setRoutine(name, value);
          else { res.writeHead(400, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: 'kind deve ser profile, alias ou routine.' })); return; }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true, profiles: getAllProfiles(), aliases: listAliases(), routines: getAllRoutines() }));
        } catch { res.writeHead(400, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: 'JSON inválido.' })); }
      });
      return;
    }
    if (req.method === 'DELETE') {
      let body = '';
      req.on('data', c => body += c);
      req.on('end', () => {
        try {
          const { kind, name } = JSON.parse(body || '{}');
          if (kind === 'profile')      deleteProfile(name);
          else if (kind === 'alias')   deleteAlias(name);
          else if (kind === 'routine') deleteRoutine(name);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true, profiles: getAllProfiles(), aliases: listAliases(), routines: getAllRoutines() }));
        } catch { res.writeHead(400); res.end(JSON.stringify({ error: 'JSON inválido.' })); }
      });
      return;
    }
  }

  // Status do Ollama local usado pelo dashboard e pelo header
  if (path === '/api/ollama/status') {
    let status = getOllamaStatus();
    if (!status.checked) {
      await checkOllamaHealth({ retries: 1, silent: true });
      status = getOllamaStatus();
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(status));
    return;
  }

  // Tenta reiniciar o serviço local do Ollama. Não bloqueia a UI esperando subir.
  if (path === '/api/ollama/restart' && req.method === 'POST') {
    exec('ollama serve', { windowsHide: true }, () => {});
    setTimeout(() => checkOllamaHealth({ retries: 1, silent: true }).catch(() => {}), 2000);
    res.writeHead(202, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
    return;
  }

  if (path === '/api/latency') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(getLatencyHistory()));
    return;
  }

  if (path === '/api/models/stats') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(getModelStats()));
    return;
  }

  if (path === '/api/models/by-task') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(getProfileStats()));
    return;
  }

  // Preferências do usuário — persistidas no SQLite
  if (path === '/api/settings') {
    if (req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(settings.getAll()));
      return;
    }
    if (req.method === 'POST') {
      let body = '';
      req.on('data', c => body += c);
      req.on('end', () => {
        try {
          const updates = JSON.parse(body || '{}');
          const allowed = ['voice', 'theme', 'ttsEnabled', 'micDevice'];
          const filtered = Object.fromEntries(
            Object.entries(updates).filter(([k]) => allowed.includes(k))
          );
          settings.setMany(filtered);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true, saved: filtered }));
        } catch { res.writeHead(400); res.end(); }
      });
      return;
    }
  }

  // Limpa apenas a conversa da sessão atual
  if (path === '/api/sessions/current' && req.method === 'DELETE') {
    let body = '';
    req.on('data', c => body += c);
    req.on('end', () => {
      try {
        const { sessionId } = JSON.parse(body || '{}');
        const id = String(sessionId || '').trim();
        if (!/^s_[a-zA-Z0-9_-]{6,80}$/.test(id)) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, error: 'sessionId inválido.' }));
          return;
        }
        history.clear(id);
        sessions.clear(id);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, sessionId: id }));
      } catch {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: 'JSON inválido.' }));
      }
    });
    return;
  }

  // Lista todas as skills disponíveis
  if (path === '/api/skills' && req.method === 'GET') {
    const python = existsSync(PYTHON_SKILLS)
      ? readdirSync(PYTHON_SKILLS).filter(f => f.endsWith('.py') && !f.startsWith('_')).map(f => f.replace('.py', ''))
      : [];
    const js = existsSync(USER_TOOLS)
      ? readdirSync(USER_TOOLS).filter(f => f.endsWith('.js') && !f.startsWith('.')).map(f => f.replace('.js', ''))
      : [];
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ python, js }));
    return;
  }

  // Instala nova skill Python
  // Auto-skills pendentes (Reflection → Skill loop): listar / aprovar / rejeitar
  if (path === '/api/skills/pending') {
    if (req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(listPendingSkills()));
      return;
    }
    if (req.method === 'POST') {
      let body = '';
      req.on('data', c => body += c);
      req.on('end', () => {
        try {
          const { action, name } = JSON.parse(body || '{}');
          const r = action === 'reject' ? rejectPendingSkill(name) : approvePendingSkill(name);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ...r, pending: listPendingSkills() }));
        } catch { res.writeHead(400); res.end(JSON.stringify({ error: 'JSON inválido.' })); }
      });
      return;
    }
  }

  if (path === '/api/skills/install' && req.method === 'POST') {
    let body = '';
    req.on('data', c => body += c);
    req.on('end', () => {
      try {
        const { name, code } = JSON.parse(body || '{}');
        if (!name || !code) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: '"name" e "code" são obrigatórios.' }));
          return;
        }
        const safeName = name.toLowerCase().replace(/[^a-z0-9_]/g, '_').slice(0, 64);
        if (!safeName) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Nome inválido.' }));
          return;
        }
        const skillPath = join(PYTHON_SKILLS, `${safeName}.py`);
        writeFileSync(skillPath, code, 'utf-8');
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, name: safeName, message: `Skill "${safeName}" instalada com sucesso.` }));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err.message }));
      }
    });
    return;
  }

  // Reindexar embeddings para fatos sem vetor (roda em background)
  if (path === '/api/memory/reindex' && req.method === 'POST') {
    res.writeHead(202, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, message: 'Reindexação iniciada em background' }));
    setImmediate(async () => {
      const all = facts.list();
      let count = 0;
      for (const f of all) {
        await facts.setWithEmbedding(f.key, f.value);
        count++;
      }
      console.log(`  [reindex] ${count} fatos reindexados com embeddings`);
    });
    return;
  }

  // Fatos memorizados pelo Samuel (Reflection Stage)
  if (path === '/api/memory/facts') {
    if (req.method === 'DELETE') {
      let body = '';
      req.on('data', c => body += c);
      req.on('end', () => {
        try {
          const { key } = JSON.parse(body || '{}');
          if (key) facts.delete(key);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true }));
        } catch { res.writeHead(400); res.end(); }
      });
    } else {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(facts.list()));
    }
    return;
  }

  // ─── Logs inteligentes ────────────────────────────────────────────────────
  if (path === '/api/logs') {
    const level  = urlObj.searchParams.get('level') || null;
    const limit  = Number(urlObj.searchParams.get('limit') || 200);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(getRecentLogs(limit, level)));
    return;
  }

  if (path === '/api/logs/alerts') {
    const limit = Number(urlObj.searchParams.get('limit') || 50);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(getAlerts(limit)));
    return;
  }

  // ─── Auditoria do pipeline ────────────────────────────────────────────────
  if (path === '/api/audit/runs') {
    const sessionId = urlObj.searchParams.get('sessionId') || null;
    const limit = Math.min(80, Math.max(1, Number(urlObj.searchParams.get('limit') || 20)));
    const runs = listRunAudits({ sessionId, limit });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ runs }));
    return;
  }

  if (path === '/api/audit/latest') {
    const sessionId = urlObj.searchParams.get('sessionId') || null;
    const run = getLatestRunAudit(sessionId);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ run, summary: summarizeRunAudit(run) }));
    return;
  }

  if (path === '/api/audit/run') {
    const id = urlObj.searchParams.get('id');
    const run = id ? getRunAudit(id) : null;
    res.writeHead(run ? 200 : 404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(run ? { run, summary: summarizeRunAudit(run) } : { error: 'Execução não encontrada.' }));
    return;
  }

  // ─── Aprendizado contínuo ──────────────────────────────────────────────────
  if (path === '/api/insights') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ insights: getInsights(), prediction: predictNextTool() }));
    return;
  }

  if (path === '/api/insights/summary') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(getDailySummary()));
    return;
  }

  if (path === '/api/proactive/log') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(getProactiveLog()));
    return;
  }

  if (path === '/api/cache/stats') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(getCacheStats()));
    return;
  }

  // ─── Timings por estágio (últimas 200 execuções) ──────────────────────────
  if (path === '/api/insights/stages') {
    const db = getDb();
    const stages = {};
    try {
      const stmt = db.prepare(
        "SELECT data FROM usage_events WHERE type = 'stage_timing' ORDER BY timestamp DESC LIMIT 1800"
      );
      const rows = [];
      while (stmt.step()) rows.push(stmt.getAsObject());
      stmt.free();
      for (const r of rows) {
        try {
          const { stage, ms } = JSON.parse(r.data || '{}');
          if (!stage || !ms) continue;
          if (!stages[stage]) stages[stage] = [];
          stages[stage].push(Number(ms));
        } catch { /* ok */ }
      }
    } catch { /* ok */ }
    const result = Object.entries(stages).map(([stage, times]) => ({
      stage,
      avg:   Math.round(times.reduce((a, b) => a + b, 0) / times.length),
      max:   Math.max(...times),
      count: times.length,
    }));
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(result));
    return;
  }

  // Vozes TTS
  if (path === '/api/voices') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(await listVoices()));
    return;
  }

  // Gera TTS
  if (path === '/api/tts' && req.method === 'POST') {
    let body = '';
    req.on('data', c => body += c);
    req.on('end', async () => {
      try {
        const { text, voice } = JSON.parse(body);
        const audioPath = await generateTTS(text, voice);
        if (!audioPath || !existsSync(audioPath)) { res.writeHead(204); res.end(); return; }
        const data     = readFileSync(audioPath);
        const mimeType = audioPath.endsWith('.wav') ? 'audio/wav' : 'audio/mpeg';
        res.writeHead(200, { 'Content-Type': mimeType, 'Content-Length': data.length });
        res.end(data);
      } catch { res.writeHead(500); res.end(); }
    });
    return;
  }

  // Testa uma voz com frase de amostra
  if (path === '/api/tts/test' && req.method === 'GET') {
    const { VOICE_CATALOG } = await import('./tts/index.js');
    const voiceId = new URL(req.url, 'http://x').searchParams.get('voice') || 'jarvis';
    const preset  = VOICE_CATALOG.find(v => v.id === voiceId);
    const sample  = preset?.sample || 'Olá, eu sou seu assistente.';
    const audioPath = await generateTTS(sample, voiceId);
    if (!audioPath || !existsSync(audioPath)) { res.writeHead(204); res.end(); return; }
    const data     = readFileSync(audioPath);
    const mimeType = audioPath.endsWith('.wav') ? 'audio/wav' : 'audio/mpeg';
    res.writeHead(200, { 'Content-Type': mimeType, 'Content-Length': data.length });
    res.end(data);
    return;
  }

  // Upload de referência para voice cloning do Samuel
  if (path === '/api/voices/clone' && req.method === 'POST') {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      try {
        const buf = Buffer.concat(chunks);
        if (buf.length < 1000) { res.writeHead(400); res.end(JSON.stringify({ error: 'Arquivo muito pequeno' })); return; }
        const dest = saveCloneRef(buf);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, path: dest, size: buf.length }));
      } catch (err) {
        res.writeHead(500); res.end(JSON.stringify({ error: err.message }));
      }
    });
    return;
  }

  // Verifica se faster-whisper está instalado
  if (path === '/api/stt/check') {
    try {
      const { stdout } = await execAsync('py -c "import faster_whisper; print(faster_whisper.__version__)"', { timeout: 6000 });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ available: true, version: stdout.trim() }));
    } catch {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ available: false, install: 'pip install faster-whisper sounddevice numpy scipy' }));
    }
    return;
  }

  // Lista microfones
  if (path === '/api/mic/list') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(await listMics()));
    return;
  }

  // Calibra microfone
  if (path === '/api/mic/calibrate' && req.method === 'POST') {
    let body = '';
    req.on('data', c => body += c);
    req.on('end', async () => {
      try {
        const { duration = 3, device = -1 } = JSON.parse(body || '{}');
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(await calibrateMic(duration, device)));
      } catch (err) {
        res.writeHead(500); res.end(JSON.stringify({ error: err.message }));
      }
    });
    return;
  }

  // Arquivos estáticos
  const filePath = join(PUBLIC, path === '/' ? 'index.html' : path);
  const ext      = extname(filePath) || '.html';
  if (existsSync(filePath)) {
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'text/plain' });
    res.end(readFileSync(filePath));
  } else {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(readFileSync(join(PUBLIC, 'index.html')));
  }
}

// ─── WebSocket handler ────────────────────────────────
function attachWS(server) {
  const wss = new WebSocketServer({ server });
  wss.on('error', handleListenError('WebSocket', HTTP_PORT));

  // Broadcast global: envia para todos os clientes conectados
  _globalBroadcast = (msg) => {
    const payload = JSON.stringify(msg);
    wss.clients.forEach(client => {
      if (client.readyState === 1) client.send(payload);
    });
  };
  setWakeWordBroadcast(_globalBroadcast);

  // Inicia agendador proativo agora que o broadcast está disponível
  initProactive(getDb(), _globalBroadcast);

  // Alertas proativos do router (Ollama caiu/voltou, modelo trocado) → UI + voz
  let _lastAlertSpoken = 0;
  onRouterEvent((ev) => {
    const level = (ev.type === 'ollama_up' || ev.type === 'model_switch') ? 'info' : 'warn';
    _globalBroadcast({ type: 'system_alert', level, event: ev.type, message: ev.message });
    if (Date.now() - _lastAlertSpoken > 20000) {
      _lastAlertSpoken = Date.now();
      generateTTS(ev.message, voiceForEvent('alert'))
        .then(p => { if (p) { const mime = p.endsWith('.mp3') ? 'audio/mpeg' : 'audio/wav'; _globalBroadcast({ type: 'audio', data: readFileSync(p).toString('base64'), mime, sessionId: 'system', ttsChunk: true }); } })
        .catch(() => {});
    }
  });

  // Aquecimentos ESCALONADOS (não saturam o boot): Ollama ~6s, TTS ~14s depois
  checkOllamaHealth().then((ok) => {
    if (!ok) return;
    setTimeout(() => warmupOllama(), 6000);
    setTimeout(() => warmupTTS().catch(() => {}), 14000);
  });

  wss.on('connection', (ws, req) => {
    const urlObj = new URL(req.url || '/', 'http://localhost');
    const sessionId = normalizeSessionId(urlObj.searchParams.get('sessionId'));

    ws.send(JSON.stringify({
      type: 'welcome',
      message: `Olá! Sou o ${NAME}. Como posso te ajudar?`,
      sessionId,
    }));

    // STT ativo por sessão (evita gravações simultâneas)
    let sttProcess = null;
    const voiceRun = createVoiceRunState({
      onCancel: (reason) => {
        logger.info('voice', `Execução cancelada por ${reason}`, { sessionId });
        if (ws.readyState === 1) {
          ws.send(JSON.stringify({ type: 'generation_cancelled', reason, sessionId }));
        }
      },
    });

    ws.on('message', async (raw) => {
      let data;
      try { data = JSON.parse(raw.toString()); } catch { return; }

      if (data.type === 'barge_in' || data.type === 'cancel_generation') {
        voiceRun.cancel(data.type);
        return;
      }

      // ── STT local via Whisper ────────────────────────────────────────────
      if (data.type === 'stt_start') {
        if (sttProcess) {
          try { sttProcess.kill(); } catch { /* ok */ }
          sttProcess = null;
        }

        const whisperScript = join(__dirname, 'mic', 'whisper_listen.py');
        const device    = String(data.device    ?? -1);
        const threshold = String(data.threshold ?? 0.008);
        const model     = String(data.model     ?? process.env.WHISPER_MODEL ?? 'small');
        // Silêncio (s) para considerar que você terminou de falar — configurável.
        // Maior = mais paciente com pausas no meio da fala (não corta cedo).
        const silence   = String((Number(process.env.TEMPO_ESPERA_FALAR) || 2000) / 1000);

        sttProcess = spawn('py', [whisperScript, device, threshold, model, silence]);

        let output = '';
        sttProcess.stdout.on('data', (chunk) => {
          const lines = (output + chunk.toString()).split('\n');
          output = lines.pop(); // guarda linha incompleta
          for (const line of lines) {
            const l = line.trim();
            if (!l) continue;
            if (l === 'LOADING_MODEL') {
              if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'stt_loading' }));
            } else if (l === 'LISTENING') {
              if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'stt_listening' }));
            } else {
              // Deve ser JSON de resultado
              try {
                const result = JSON.parse(l);
                if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'stt_result', ...result }));
              } catch { /* linha não-JSON, ignora */ }
            }
          }
        });

        sttProcess.stderr.on('data', (chunk) => {
          console.warn('[STT]', chunk.toString().slice(0, 120));
        });

        sttProcess.on('close', () => { sttProcess = null; });
        return;
      }

      if (data.type === 'stt_cancel') {
        if (sttProcess) { try { sttProcess.kill(); } catch { /* ok */ } sttProcess = null; }
        if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'stt_cancelled' }));
        return;
      }

      // ── Feedback interativo do usuário ─────────────────────────────────────
      if (data.type === 'feedback') {
        const rating = Number(data.rating);
        if (rating >= 1 && rating <= 5) {
          try {
            getDb().run(
              'INSERT INTO feedback (session_id, rating, message_preview, emotion, timestamp) VALUES (?, ?, ?, ?, ?)',
              [sessionId, rating, String(data.preview || '').slice(0, 120), data.emotion || null, Date.now()]
            );
            logger.info('feedback', `Avaliação ${rating}/5 recebida`, { sessionId, emotion: data.emotion });
          } catch (e) {
            logger.warn('feedback', `Erro ao salvar feedback: ${e.message}`);
          }
          if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'feedback_ack', rating }));
        }
        return;
      }

      if (data.type !== 'chat') return;

      voiceRun.cancel('new_chat');
      const runRef = voiceRun.startRun();

      if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'thinking', sessionId }));

      try {
        const result = await runPipeline({
          userMessage: data.message,
          sessionId,
          tools,
          voice: data.voice || process.env.TTS_VOICE || 'jarvis',
          onUpdate:      (u) => { if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'update', ...u })); },
          onStreamToken: (t) => { if (!runRef.cancelled && ws.readyState === 1) ws.send(JSON.stringify({ type: 'stream_token', token: t })); },
          isCancelled:   () => !!runRef.cancelled,
        });

        if (runRef.cancelled) {
          if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'done', cancelled: true, sessionId }));
          return;
        }

        if (ws.readyState === 1) {
          ws.send(JSON.stringify({
            type: 'response',
            message: result.message,
            toolsUsed: result.toolsUsed || [],
            sessionId,
          }));
        }

        // TTS neural assíncrono
        voiceRun.setActiveSpeech(runRef);
        generateTTS(result.message, voiceForEvent(result.toolsUsed?.length ? 'execution' : 'normal', data.voice)).then(audioPath => {
          if (runRef?.cancelled) return;
          if (audioPath && existsSync(audioPath) && ws.readyState === 1) {
            const mime = audioPath.endsWith('.wav') ? 'audio/wav' : 'audio/mpeg';
            ws.send(JSON.stringify({
              type: 'audio',
              data: readFileSync(audioPath).toString('base64'),
              mime,
              sessionId,
            }));
          }
        }).catch(() => {}).finally(() => {
          voiceRun.clearActiveSpeech(runRef);
        });

      } catch (err) {
        console.error('Pipeline:', err.message);
        if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'error', message: 'Erro interno.', sessionId }));
        generateTTS('Erro interno.', voiceForEvent('error')).then(audioPath => {
          if (audioPath && existsSync(audioPath) && ws.readyState === 1) {
            const mime = audioPath.endsWith('.wav') ? 'audio/wav' : 'audio/mpeg';
            ws.send(JSON.stringify({ type: 'audio', data: readFileSync(audioPath).toString('base64'), mime, sessionId }));
          }
        }).catch(() => {});
      } finally {
        voiceRun.clearRun(runRef);
      }
    });

    ws.on('close', () => {
      // Para o microfone se estiver ativo
      if (sttProcess) { try { sttProcess.kill(); } catch { /* ok */ } }
      voiceRun.cancel('ws_close');

      // Gera resumo da sessão em background — salva como fato com embedding
      triggerSessionSummary(sessionId);
    });
    ws.on('error', (e) => logger.warn('ws', e.message));
  });
}

// ─── Cria e inicia servidores ─────────────────────────
const httpServer  = http.createServer(requestHandler);
const cert        = getCert();
const httpsServer = cert ? https.createServer({ key: cert.key, cert: cert.cert }, requestHandler) : null;

attachWS(httpServer);
if (httpsServer) attachWS(httpsServer);

function handleListenError(kind, port) {
  return (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error('');
      console.error(`[server] Nao consegui iniciar ${kind}: a porta ${port} ja esta em uso.`);
      console.error('[server] Provavelmente ja existe uma instancia do Samuel aberta.');
      console.error(`[server] No PowerShell, veja o dono da porta com: Get-NetTCPConnection -LocalPort ${port} -State Listen`);
      console.error('[server] Ou use: npm run start:safe');
      console.error('');
      process.exit(1);
    }
    console.error(`[server] Erro ao iniciar ${kind}:`, err.message);
    process.exit(1);
  };
}

httpServer.on('error', handleListenError('HTTP', HTTP_PORT));
if (httpsServer) httpsServer.on('error', handleListenError('HTTPS', HTTPS_PORT));

httpServer.listen(HTTP_PORT, () => {
  const startHttps = () => {
    console.log('');
    console.log(`╔═══════════════════════════════════════════╗`);
    console.log(`║         ${NAME} AI está rodando!             ║`);
    console.log(`╠═══════════════════════════════════════════╣`);
    console.log(`║  🌐  HTTP:  http://localhost:${HTTP_PORT}         ║`);
    if (httpsServer) {
    console.log(`║  🔐  HTTPS: https://localhost:${HTTPS_PORT}        ║`);
    console.log(`║  🎙️   USE HTTPS PARA VOZ FUNCIONAR         ║`);
    }
    console.log(`║  🔧  Tools: ${String(tools.length).padEnd(3)} carregadas                ║`);
    console.log(`╚═══════════════════════════════════════════╝`);
    if (httpsServer) {
      console.log('');
      console.log('  1. Abra: https://localhost:5443');
      console.log('  2. Chrome: "Avançado" → "Ir para localhost (não seguro)"');
      console.log('  3. Isso só precisa fazer uma vez!');
    }
    console.log('');
  };

  if (httpsServer) {
    httpsServer.listen(HTTPS_PORT, startHttps);
  } else {
    startHttps();
  }
});
