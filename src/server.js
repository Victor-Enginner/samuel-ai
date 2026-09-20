/**
 * Samuel AI — Servidor Principal
 * HTTP (5070) + HTTPS (5443) + WebSocket + TTS Neural
 */

import http          from 'http';
import https         from 'https';
import { exec, spawn } from 'child_process';
import { promisify } from 'util';
import { WebSocketServer }              from 'ws';
import { readFileSync, writeFileSync, existsSync, readdirSync, statSync } from 'fs';
import { fileURLToPath }                from 'url';
import { dirname, join, extname, resolve, sep } from 'path';
import { loadEnv }                      from './utils/env.js';
import { getCert }                      from './utils/cert.js';
import { initMemory, facts, settings, history, sessions, getDb } from './memory/index.js';

/** Helper: query SQL direta no banco de memória (sql.js) — usado pelo histórico de sessões. */
function queryDb(sql, params = []) {
  const stmt = getDb().prepare(sql);
  stmt.bind(params);
  const rows = [];
  while (stmt.step()) rows.push(stmt.getAsObject());
  stmt.free();
  return rows;
}
import { loadTools }                    from './tools/loader.js';
import { runPipeline }                  from './pipeline/index.js';
import { generateTTS, listVoices, saveCloneRef, xttsAvailable, cloneRefExists, warmupTTS } from './tts/index.js';
import { createSentenceTTSStream } from './tts/stream.js';
import { createToolLeakGuard, stripToolLeak } from './tts/toolLeakGuard.js';
import { FALHA_SOBRIA } from './personas/cavaleiro.js';
import { matchNavCommand, NAV_ROUTES } from './system/navCommands.js';
import {
  checkOllamaHealth,
  getLatencyHistory,
  getModelStats,
  getOllamaStatus,
  getProfileStats,
  getRouterStats,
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
import { initReminders }                    from './proactive/reminders.js';
import { triggerSessionSummary }            from './pipeline/summarize.js';
import { initCache, getCacheStats }         from './pipeline/responseCache.js';
import { collectSystemDiagnostic }          from './system/diagnostic.js';
import { getWorkingMemorySnapshot, isValidSessionId } from './system/workingMemory.js';
import { getLatestRunAudit, getRunAudit, listRunAudits, summarizeRunAudit } from './system/runAudit.js';
import { buildVoiceStatus, createVoiceRunState, voiceForEvent } from './system/voiceControl.js';
import { clearSessionMode, modeStatus, setSessionMode } from './system/operationModes.js';
import { buildToolCatalog }                 from './tools/catalog.js';
import { mediaMimeForFile, MEDIA_DIR }      from './media/store.js';
import { isRunning as wakeWordRunning, setWakeWordBroadcast, startWakeWord, stopWakeWord } from './voice/wakeword_manager.js';
import {
  DEFAULT_JSON_LIMIT,
  DEFAULT_UPLOAD_LIMIT,
  DEFAULT_WS_LIMIT,
  RateLimiter,
  RequestError,
  applyCors,
  applySecurityHeaders,
  createSecurityContext,
  readJsonBody,
  readRequestBody,
} from './security/httpSecurity.js';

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
const security   = createSecurityContext(process.env, { httpPort: HTTP_PORT, httpsPort: HTTPS_PORT });
const rateLimiter = new RateLimiter();
const JSON_BODY_LIMIT = Math.min(1024, Math.max(16, Number(process.env.SAMUEL_JSON_BODY_LIMIT_KB) || (DEFAULT_JSON_LIMIT / 1024))) * 1024;
const UPLOAD_LIMIT = Math.min(50, Math.max(1, Number(process.env.SAMUEL_UPLOAD_LIMIT_MB) || (DEFAULT_UPLOAD_LIMIT / 1024 / 1024))) * 1024 * 1024;
const WS_PAYLOAD_LIMIT = Math.min(4096, Math.max(64, Number(process.env.SAMUEL_WS_MAX_PAYLOAD_KB) || (DEFAULT_WS_LIMIT / 1024))) * 1024;

const RATE_LIMITS = {
  api:           { max: 180, windowMs: 60_000 },
  tts:           { max: 20,  windowMs: 60_000 },
  calibration:   { max: 10,  windowMs: 60_000 },
  admin:         { max: 10,  windowMs: 10 * 60_000 },
  upload:        { max: 5,   windowMs: 60 * 60_000 },
  wsConnection:  { max: 20,  windowMs: 60_000 },
  wsMessage:     { max: 90,  windowMs: 60_000 },
};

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

function clientAddress(req) {
  return req.socket?.remoteAddress || 'unknown';
}

function sendJson(res, statusCode, body) {
  if (res.writableEnded || res.destroyed) return;
  res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

function consumeRateLimit(req, res, scope, config) {
  const result = rateLimiter.consume(`${scope}:${clientAddress(req)}`, config);
  res.setHeader('X-RateLimit-Remaining', String(result.remaining));
  if (result.allowed) return true;
  res.setHeader('Retry-After', String(Math.max(1, Math.ceil(result.retryAfterMs / 1000))));
  sendJson(res, 429, { ok: false, error: 'Muitas solicitações. Aguarde um momento e tente novamente.' });
  return false;
}

function bodyError(res, err) {
  const statusCode = err instanceof RequestError ? err.statusCode : 500;
  sendJson(res, statusCode, { ok: false, error: statusCode === 500 ? 'Erro interno.' : err.message });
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

  applySecurityHeaders(res);
  if (!applyCors(req, res, security)) {
    sendJson(res, 403, { ok: false, error: 'Origem não autorizada.' });
    return;
  }
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }

  // Troca o código exibido no terminal por uma sessão HttpOnly. O código nunca
  // precisa ficar em localStorage, query string ou JavaScript após o bootstrap.
  if (path === '/api/auth/bootstrap' && req.method === 'POST') {
    if (!consumeRateLimit(req, res, 'auth', RATE_LIMITS.admin)) return;
    if (!security.isAuthorized(req, { allowCookie: false })) {
      sendJson(res, 401, { ok: false, error: 'Código de acesso inválido.' });
      return;
    }
    security.setSessionCookie(req, res);
    sendJson(res, 200, { ok: true });
    return;
  }

  // Toda API operacional é autenticada. Arquivos estáticos continuam públicos
  // apenas no endereço local para a tela de pareamento poder ser exibida.
  if (path.startsWith('/api/') && !security.isAuthorized(req)) {
    sendJson(res, 401, { ok: false, error: 'Acesso não autorizado.' });
    return;
  }
  if (path.startsWith('/api/')) {
    res.setHeader('Cache-Control', 'no-store');
    if (!consumeRateLimit(req, res, 'api', RATE_LIMITS.api)) return;
  }

  if (path === '/api/auth/status') {
    sendJson(res, 200, { authenticated: true });
    return;
  }

  // Health
  if (path === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok', name: NAME, version: '1.0.0' }));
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
      try {
        const { mode, acao } = await readJsonBody(req, { maxBytes: JSON_BODY_LIMIT });
        const active = acao === 'sair' ? clearSessionMode(sessionId) : setSessionMode(sessionId, mode);
        if (!active) {
          sendJson(res, 400, { ok: false, error: 'Modo inválido.' });
          return;
        }
        sendJson(res, 200, { ok: true, ...modeStatus(sessionId) });
      } catch (err) { bodyError(res, err); }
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
      try {
        const { kind, name, value } = await readJsonBody(req, { maxBytes: JSON_BODY_LIMIT });
        if (!name || typeof value !== 'string' || !value.trim()) { sendJson(res, 400, { error: 'name e value são obrigatórios.' }); return; }
        if (kind === 'profile')      setProfile(name, value);
        else if (kind === 'alias')   setAlias(name, value);
        else if (kind === 'routine') setRoutine(name, value);
        else { sendJson(res, 400, { error: 'kind deve ser profile, alias ou routine.' }); return; }
        sendJson(res, 200, { ok: true, profiles: getAllProfiles(), aliases: listAliases(), routines: getAllRoutines() });
      } catch (err) { bodyError(res, err); }
      return;
    }
    if (req.method === 'DELETE') {
      try {
        const { kind, name } = await readJsonBody(req, { maxBytes: JSON_BODY_LIMIT });
        if (kind === 'profile')      deleteProfile(name);
        else if (kind === 'alias')   deleteAlias(name);
        else if (kind === 'routine') deleteRoutine(name);
        else { sendJson(res, 400, { error: 'kind deve ser profile, alias ou routine.' }); return; }
        sendJson(res, 200, { ok: true, profiles: getAllProfiles(), aliases: listAliases(), routines: getAllRoutines() });
      } catch (err) { bodyError(res, err); }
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
    if (!consumeRateLimit(req, res, 'ollama-restart', RATE_LIMITS.admin)) return;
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
      try {
        const updates = await readJsonBody(req, { maxBytes: JSON_BODY_LIMIT });
        const allowed = ['voice', 'theme', 'ttsEnabled', 'micDevice', 'autoSend', 'micSens', 'pinnedSessions', 'karaoke', 'quickBarVisible'];
        const filtered = Object.fromEntries(
          Object.entries(updates).filter(([k]) => allowed.includes(k))
        );
        settings.setMany(filtered);
        sendJson(res, 200, { ok: true, saved: filtered });
      } catch (err) { bodyError(res, err); }
      return;
    }
  }

  // Limpa apenas a conversa da sessão atual
  if (path === '/api/sessions/current' && req.method === 'DELETE') {
    try {
      const { sessionId } = await readJsonBody(req, { maxBytes: JSON_BODY_LIMIT });
      const id = String(sessionId || '').trim();
      if (!/^s_[a-zA-Z0-9_-]{6,80}$/.test(id)) {
        sendJson(res, 400, { ok: false, error: 'sessionId inválido.' });
        return;
      }
      history.clear(id);
      sessions.clear(id);
      sendJson(res, 200, { ok: true, sessionId: id });
    } catch (err) { bodyError(res, err); }
    return;
  }

  // ── Histórico de sessões (estilo ChatGPT/Claude) ─────────────────────────────
  // Lista as sessões passadas (com preview da 1ª mensagem e contagem)
  if (path === '/api/sessions' && req.method === 'GET') {
    try {
      const rows = queryDb(`
        SELECT session_id,
               MIN(id)                                   AS first_id,
               COUNT(*)                                  AS msg_count,
               MAX(timestamp)                            AS last_ts
        FROM history
        GROUP BY session_id
        ORDER BY last_ts DESC
        LIMIT 60
      `);
      const sessionsList = [];
      for (const r of rows) {
        // Título automático: 1ª mensagem do usuário da sessão, limpa e cortada.
        // Zero tokens de LLM — heurística instantânea.
        const firstUser = queryDb(
          "SELECT content FROM history WHERE session_id = ? AND role = 'user' ORDER BY id ASC LIMIT 1",
          [r.session_id]
        );
        let title = String(firstUser[0]?.content || '').replace(/\s+/g, ' ').trim();
        if (!title) title = '(sem título)';
        if (title.length > 60) title = title.slice(0, 60).trim() + '…';
        sessionsList.push({
          sessionId: r.session_id,
          title,
          msgCount: Number(r.msg_count || 0),
          lastTs: Number(r.last_ts || 0),
        });
      }
      sendJson(res, 200, { ok: true, sessions: sessionsList });
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err.message?.slice(0, 120) });
    }
    return;
  }

  // Mensagens de uma sessão específica (para recarregar a conversa na tela)
  if (path === '/api/sessions/messages' && req.method === 'GET') {
    const id = String(urlObj.searchParams.get('sessionId') || '').trim();
    if (!/^s_[a-zA-Z0-9_-]{6,80}$/.test(id)) {
      sendJson(res, 400, { ok: false, error: 'sessionId inválido.' });
      return;
    }
    try {
      const rows = queryDb(
        'SELECT role, content, timestamp FROM history WHERE session_id = ? ORDER BY id ASC LIMIT 400',
        [id]
      );
      sendJson(res, 200, { ok: true, sessionId: id, messages: rows });
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err.message?.slice(0, 120) });
    }
    return;
  }

  // Busca em TODAS as mensagens do histórico (não só o preview da 1ª).
  // Retorna sessões com snippet do trecho que casou.
  if (path === '/api/sessions/search' && req.method === 'GET') {
    const q = String(urlObj.searchParams.get('q') || '').trim().slice(0, 80);
    if (q.length < 2) {
      sendJson(res, 200, { ok: true, results: [] });
      return;
    }
    try {
      // Escapa % e _ para o LIKE não casar demais; ESCAPE '\' no SQL
      const like = `%${q.replace(/[\\%_]/g, (m) => '\\' + m)}%`;
      const rows = queryDb(
        "SELECT session_id, content, timestamp FROM history WHERE content LIKE ? ESCAPE '\\' ORDER BY id DESC LIMIT 80",
        [like]
      );
      const seen = new Set();
      const results = [];
      const qLower = q.toLowerCase();
      for (const r of rows) {
        if (seen.has(r.session_id)) continue;
        seen.add(r.session_id);
        const content = String(r.content || '');
        const idx = content.toLowerCase().indexOf(qLower);
        let snippet = content.replace(/\s+/g, ' ').trim();
        if (snippet.length > 100) snippet = snippet.slice(0, 100) + '…';
        if (idx >= 0) {
          const start = Math.max(0, idx - 35);
          snippet = (start > 0 ? '…' : '') + content.slice(start, idx + 65).replace(/\s+/g, ' ').trim() + '…';
        }
        results.push({ sessionId: r.session_id, snippet, lastTs: Number(r.timestamp || 0), msgCount: 0 });
        if (results.length >= 15) break;
      }
      // msgCount real para os resultados (uma query por sessão, máx 15)
      for (const r of results) {
        const c = queryDb('SELECT COUNT(*) AS n FROM history WHERE session_id = ?', [r.sessionId]);
        r.msgCount = Number(c[0]?.n || 0);
      }
      sendJson(res, 200, { ok: true, results });
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err.message?.slice(0, 120) });
    }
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
      if (!consumeRateLimit(req, res, 'skills-pending', RATE_LIMITS.admin)) return;
      try {
        const { action, name } = await readJsonBody(req, { maxBytes: JSON_BODY_LIMIT });
        if (!['approve', 'reject'].includes(action) || !name) {
          sendJson(res, 400, { error: 'Ação ou nome inválido.' });
          return;
        }
        const r = action === 'reject' ? rejectPendingSkill(name) : approvePendingSkill(name);
        sendJson(res, 200, { ...r, pending: listPendingSkills() });
      } catch (err) { bodyError(res, err); }
      return;
    }
  }

  if (path === '/api/skills/install' && req.method === 'POST') {
    if (!consumeRateLimit(req, res, 'skills-install', RATE_LIMITS.upload)) return;
    try {
      const { name, code } = await readJsonBody(req, { maxBytes: JSON_BODY_LIMIT });
      if (!name || typeof code !== 'string' || !code.trim()) {
        sendJson(res, 400, { error: '"name" e "code" são obrigatórios.' });
        return;
      }
      if (Buffer.byteLength(code, 'utf8') > 200 * 1024) {
        sendJson(res, 413, { error: 'A skill excede o limite de 200 KB.' });
        return;
      }
      const safeName = String(name).toLowerCase().replace(/[^a-z0-9_]/g, '_').slice(0, 64);
      if (!safeName) {
        sendJson(res, 400, { error: 'Nome inválido.' });
        return;
      }
      const skillPath = join(PYTHON_SKILLS, `${safeName}.py`);
      writeFileSync(skillPath, code, 'utf-8');
      sendJson(res, 200, { ok: true, name: safeName, message: `Skill "${safeName}" instalada com sucesso.` });
    } catch (err) { bodyError(res, err); }
    return;
  }

  // Reindexar embeddings para fatos sem vetor (roda em background)
  if (path === '/api/memory/reindex' && req.method === 'POST') {
    if (!consumeRateLimit(req, res, 'memory-reindex', RATE_LIMITS.admin)) return;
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
      try {
        const { key } = await readJsonBody(req, { maxBytes: JSON_BODY_LIMIT });
        if (key) facts.delete(key);
        sendJson(res, 200, { ok: true });
      } catch (err) { bodyError(res, err); }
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
    if (!consumeRateLimit(req, res, 'tts', RATE_LIMITS.tts)) return;
    try {
      const { text, voice } = await readJsonBody(req, { maxBytes: 64 * 1024 });
      if (typeof text !== 'string' || !text.trim() || text.length > 10_000) {
        sendJson(res, 400, { error: 'Texto inválido para voz.' });
        return;
      }
      const audioPath = await generateTTS(text, voice);
      if (!audioPath || !existsSync(audioPath)) { res.writeHead(204); res.end(); return; }
      const data     = readFileSync(audioPath);
      const mimeType = audioPath.endsWith('.wav') ? 'audio/wav' : 'audio/mpeg';
      res.writeHead(200, { 'Content-Type': mimeType, 'Content-Length': data.length });
      res.end(data);
    } catch (err) { bodyError(res, err); }
    return;
  }

  // Testa uma voz com frase de amostra
  if (path === '/api/tts/test' && req.method === 'GET') {
    if (!consumeRateLimit(req, res, 'tts-test', RATE_LIMITS.tts)) return;
    const { VOICE_CATALOG } = await import('./tts/index.js');
    const voiceId = new URL(req.url, 'http://x').searchParams.get('voice') || 'faber';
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
    if (!consumeRateLimit(req, res, 'voice-clone', RATE_LIMITS.upload)) return;
    try {
      if (!/^audio\/(wav|wave|x-wav)$/i.test(String(req.headers['content-type'] || ''))) {
        sendJson(res, 415, { error: 'Envie um arquivo de áudio WAV.' });
        return;
      }
      const buf = await readRequestBody(req, { maxBytes: UPLOAD_LIMIT, timeoutMs: 30_000 });
      if (buf.length < 1000) { sendJson(res, 400, { error: 'Arquivo muito pequeno.' }); return; }
      const dest = saveCloneRef(buf);
      sendJson(res, 200, { ok: true, path: dest, size: buf.length });
    } catch (err) { bodyError(res, err); }
    return;
  }

  // Verifica se faster-whisper está instalado
  if (path === '/api/stt/check') {
    try {
      const { stdout } = await execAsync('py -c "import faster_whisper; print(faster_whisper.__version__)"', { timeout: 60000 });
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
    if (!consumeRateLimit(req, res, 'mic-calibrate', RATE_LIMITS.calibration)) return;
    try {
      const { duration = 3, device = -1 } = await readJsonBody(req, { maxBytes: 16 * 1024 });
      const safeDuration = Math.min(15, Math.max(1, Number(duration) || 3));
      const safeDevice = Number.isInteger(Number(device)) ? Number(device) : -1;
      sendJson(res, 200, await calibrateMic(safeDuration, safeDevice));
    } catch (err) { bodyError(res, err); }
    return;
  }

  if (path.startsWith('/api/')) {
    sendJson(res, 404, { ok: false, error: 'Rota não encontrada.' });
    return;
  }

  // ─── Mídia gerada (imagens/vídeos do chat) — /media/:hash.ext ────────────
  // Serve arquivos APENAS de data/media, nome validado contra /^media\/[a-f0-9]{24}\.(png|jpg|webp|gif|mp4|webm)$/.
  // Vídeo usa Range (206) para seek funcionar no player do chat.
  if (path.startsWith('/media/')) {
    if (!/^\/media\/[a-f0-9]{24}\.(png|jpg|webp|gif|mp4|webm)$/.test(path)) {
      sendJson(res, 404, { ok: false, error: 'Mídia não encontrada.' });
      return;
    }
    const mediaName = path.slice('/media/'.length);
    const mime = mediaMimeForFile(mediaName);
    const mediaPath = resolve(MEDIA_DIR, mediaName);
    if (!mime || !mediaPath.startsWith(`${resolve(MEDIA_DIR)}${sep}`) || !existsSync(mediaPath)) {
      sendJson(res, 404, { ok: false, error: 'Mídia não encontrada.' });
      return;
    }
    const stat = statSync(mediaPath);
    const rangeHeader = req.headers.range;
    const baseHeaders = {
      'Content-Type': mime,
      'Cache-Control': 'public, max-age=31536000, immutable', // nome é hash → cache eterno
      'Accept-Ranges': 'bytes',
    };
    if (rangeHeader && /^bytes=\d*-\d*$/.test(rangeHeader)) {
      const [startRaw, endRaw] = rangeHeader.replace('bytes=', '').split('-');
      let start = startRaw ? Number(startRaw) : 0;
      let end = endRaw ? Number(endRaw) : stat.size - 1;
      if (start > end || start >= stat.size) {
        res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
        res.end();
        return;
      }
      end = Math.min(end, stat.size - 1);
      const chunk = readFileSync(mediaPath).subarray(start, end + 1);
      res.writeHead(206, {
        ...baseHeaders,
        'Content-Range': `bytes ${start}-${end}/${stat.size}`,
        'Content-Length': chunk.length,
      });
      res.end(chunk);
      return;
    }
    res.writeHead(200, { ...baseHeaders, 'Content-Length': stat.size });
    res.end(readFileSync(mediaPath));
    return;
  }

  // Arquivos estáticos — containment explícito impede leitura fora de public/.
  const publicRoot = resolve(PUBLIC);
  const requested = path === '/' ? 'index.html' : `.${path}`;
  const filePath = resolve(publicRoot, requested);
  if (filePath !== publicRoot && !filePath.startsWith(`${publicRoot}${sep}`)) {
    sendJson(res, 403, { ok: false, error: 'Caminho não autorizado.' });
    return;
  }
  const ext      = extname(filePath) || '.html';
  // Só serve ARQUIVO. Uma URL que aponta para uma PASTA (ex.: /voice, /assets, /holo) fazia o
  // readFileSync lançar EISDIR fora de try/catch e DERRUBAVA o processo inteiro do Samuel.
  // Pasta agora cai no fallback (index.html), como qualquer caminho desconhecido.
  let isFile = false;
  try { isFile = statSync(filePath).isFile(); } catch { /* não existe */ }
  if (isFile) {
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'text/plain' });
    res.end(readFileSync(filePath));
  } else {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(readFileSync(join(PUBLIC, 'index.html')));
  }
}

// ─── WebSocket handler ────────────────────────────────
function attachWS(server) {
  const wss = new WebSocketServer({
    server,
    maxPayload: WS_PAYLOAD_LIMIT,
    perMessageDeflate: false,
    verifyClient: (info, done) => {
      if (!security.isAllowedOrigin(info.origin || info.req.headers.origin)) {
        done(false, 403, 'Origem não autorizada');
        return;
      }
      if (!security.isAuthorized(info.req)) {
        done(false, 401, 'Acesso não autorizado');
        return;
      }
      const limit = rateLimiter.consume(`ws-connect:${clientAddress(info.req)}`, RATE_LIMITS.wsConnection);
      if (!limit.allowed) {
        done(false, 429, 'Muitas conexões');
        return;
      }
      done(true);
    },
  });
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
  // Motor de lembretes/agendamentos (estava importado mas NUNCA iniciado —
  // lembretes criados pela tool lembrete_criar não disparavam!)
  initReminders(_globalBroadcast, (text) => generateTTS(text, process.env.TTS_VOICE || 'faber'));

  // Alertas proativos do router (Ollama caiu/voltou, modelo trocado) → UI + voz
  let _lastAlertSpoken = 0;
  onRouterEvent((ev) => {
    if (ev.type?.startsWith('provider_')) {
      _globalBroadcast({ ...ev, event: ev.type, type: 'router_status' });
      return;
    }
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
  // O TTS (Piper) é independente do Ollama: aquecer SÓ quando o Ollama estava online deixava a 1ª fala pagar ~11-17 s
  // de partida a frio sempre que o Ollama estivesse desligado (o caso do Samuel só com LLM em nuvem).
  checkOllamaHealth().then((ok) => {
    if (ok) setTimeout(() => warmupOllama(), 6000);
    setTimeout(() => warmupTTS().catch(() => {}), ok ? 14000 : 3000);
    // índice de programas instalados (1 chamada PowerShell ~7 s) já quente quando o usuário pedir "abre o X"
    setTimeout(() => import('./system/appFinder.js').then((m) => m.listInstalledApps()).catch(() => {}), 5000);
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
      const messageLimit = rateLimiter.consume(`ws-message:${clientAddress(req)}`, RATE_LIMITS.wsMessage);
      if (!messageLimit.allowed) {
        if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'error', message: 'Muitas solicitações. Aguarde um momento.' }));
        ws.close(1008, 'rate_limit');
        return;
      }

      let data;
      try { data = JSON.parse(raw.toString()); }
      catch {
        if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'error', message: 'Mensagem inválida.' }));
        return;
      }

      if (!data || typeof data !== 'object' || typeof data.type !== 'string') return;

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
        const deviceNum = Number(data.device ?? -1);
        const thresholdNum = Number(data.threshold ?? 0.008);
        const requestedModel = String(data.model ?? process.env.WHISPER_MODEL ?? 'small');
        const device    = String(Number.isInteger(deviceNum) ? deviceNum : -1);
        const threshold = String(Math.min(1, Math.max(0.0001, Number.isFinite(thresholdNum) ? thresholdNum : 0.008)));
        const model     = /^[a-zA-Z0-9._-]{1,50}$/.test(requestedModel) ? requestedModel : 'small';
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

      const userMessage = typeof data.message === 'string' ? data.message.trim() : '';
      if (!userMessage || userMessage.length > 20_000) {
        if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'error', message: 'A mensagem está vazia ou excede o limite permitido.', sessionId }));
        return;
      }

      // Origem da mensagem: 'voice' (sessão duplex/VAD) ativa o modo de resposta
      // falável no pipeline — frases curtas, sem listas, prontas para TTS.
      const inputSource = data.inputSource === 'voice' ? 'voice' : 'text';

      // ── Navegação entre telas por comando ("modo holograma", "voltar ao chat"): determinístico, sem LLM ──
      const _nav = matchNavCommand(userMessage);
      if (_nav) {
        const _ui = data.ui === 'holo' ? 'holo' : 'main'; // tela de onde a mensagem veio (o holo informa)
        const _already = _ui === _nav;
        const _say = _already
          ? (_nav === 'holo' ? 'O modo holograma já está ativo.' : 'O chat já está ativo.')
          : (_nav === 'holo' ? 'Iniciando modo holograma.' : 'Retornando ao chat.');
        if (ws.readyState === 1) {
          ws.send(JSON.stringify({ type: 'response', message: _say, toolsUsed: [], media: [], sessionId }));
          if (!_already) ws.send(JSON.stringify({ type: 'navigate', to: NAV_ROUTES[_nav], sessionId }));
          ws.send(JSON.stringify({ type: 'done', sessionId }));
        }
        return;
      }
      const chatStartMs = Date.now(); // telemetria TTFA (time-to-first-audio)
      let   firstAudioSent = false;
      let   firstTokenMs = 0;

      voiceRun.cancel('new_chat');
      // (a streamTTS do turno anterior é abortada por isCancelled() — voiceRun.cancel já a marcou)
      const runRef = voiceRun.startRun();

      // ── Stream TTS por frase (time-to-first-audio) ──
      const streamTTS = createSentenceTTSStream({
        send: (msg) => {
          if (ws.readyState !== 1) return;
          if (!firstAudioSent && msg.includes('"type":"audio"')) {
            firstAudioSent = true;
            const ttfaMs = Date.now() - chatStartMs;
            console.log(`[TTFA] ${ttfaMs}ms até o 1º chunk de áudio (fonte: ${inputSource})`);
            // Métrica para o painel de voz no cliente
            ws.send(JSON.stringify({ type: 'voice_metrics', ttfaMs, firstTokenMs, inputSource, sessionId }));
          }
          ws.send(msg);
        },
        voice: voiceForEvent('normal', data.voice),
        isCancelled: () => !!runRef.cancelled,
      });

      // Barreira contra vazamento de "tool_call …" para a fala/tela (o texto chega em pedaços).
      const leakGuard = createToolLeakGuard();

      if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'thinking', sessionId }));

      try {
        const result = await runPipeline({
          userMessage,
          sessionId,
          tools,
          inputSource,
          voice: data.voice || process.env.TTS_VOICE || 'faber',
          onUpdate:      (u) => {
            if (ws.readyState !== 1) return;
            // Progresso de mídia em tempo real (gerando imagem/vídeo) → evento próprio
            // para o card animado da interface; demais updates seguem como 'update'.
            if (u?.type === 'media_progress') {
              const { type, ...mediaEvent } = u;
              ws.send(JSON.stringify({ type: 'media_progress', sessionId, ...mediaEvent }));
              return;
            }
            ws.send(JSON.stringify({ type: 'update', ...u }));
          },
          onStreamToken: (rawToken) => {
            const t = leakGuard.push(rawToken);
            if (!t) return; // segurando a cauda p/ detectar marcador partido, ou já vazou
            if (!runRef.cancelled && ws.readyState === 1) ws.send(JSON.stringify({ type: 'stream_token', token: t }));
            if (!firstTokenMs) firstTokenMs = Date.now() - chatStartMs;
            // ── TIME-TO-FIRST-AUDIO (Salto de latência) ──
            // Alimenta o TTS por frase: a 1ª frase do stream vai para síntese
            // ENQUANTO o modelo ainda gera o resto. O áudio sai em paralelo à
            // geração, cortando o tempo até a 1ª palavra falada em ~50-70%.
            if (streamTTS && !runRef.cancelled) streamTTS.pushToken(t);
          },
          isCancelled:   () => !!runRef.cancelled,
          abortSignal:   runRef.signal,
        });

        // Solta a cauda retida e limpa vazamento de ferramenta da resposta final.
        const _tail = leakGuard.flush();
        if (_tail && !runRef.cancelled) {
          if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'stream_token', token: _tail }));
          streamTTS.pushToken(_tail);
        }
        if (result && typeof result.message === 'string') {
          result.message = stripToolLeak(result.message);
          if (!result.message.trim() && leakGuard.leaked) result.message = FALHA_SOBRIA;
        }

        if (runRef.cancelled) {
          if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'done', cancelled: true, sessionId }));
          return;
        }

        if (ws.readyState === 1) {
          ws.send(JSON.stringify({
            type: 'response',
            message: result.message,
            toolsUsed: result.toolsUsed || [],
            media: result.media || [],
            sessionId,
          }));
        }

        // ── TTS neural assíncrono ────────────────────────────────────────────
        // Se o stream TTS por frase já gerou os chunks, só fechamos o buffer
        // final (última frase parcial). Caso contrário (fallback não-streamado),
        // caímos no caminho antigo de 1 áudio completo.
        voiceRun.setActiveSpeech(runRef);
        if (streamTTS.hasStarted()) {
          // Fecha o buffer final (última frase parcial) e sinaliza fim do ciclo.
          // O tts_done sai dentro de finish(); aqui garantimos o `done` mesmo
          // se o TTS for abortado — a UI nunca pode ficar presa no turno.
          streamTTS.finish()
            .catch(() => {})
            .finally(() => {
              voiceRun.clearActiveSpeech(runRef);
              if (!runRef.cancelled && ws.readyState === 1) {
                ws.send(JSON.stringify({ type: 'done', sessionId }));
              }
            });
          return;
        }
        generateTTS(result.message, voiceForEvent(result.toolsUsed?.length ? 'execution' : 'normal', data.voice)).then(audioPath => {
          if (runRef?.cancelled) {
            if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'done', cancelled: true, sessionId }));
            return;
          }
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
          // Fim do ciclo no fallback não-streamado: UI destrava mesmo sem áudio.
          if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'done', cancelled: !!runRef.cancelled, sessionId }));
        });

      } catch (err) {
        console.error('Pipeline:', err.message);
        if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'error', message: 'Erro interno.', sessionId }));
        generateTTS('Erro interno.', voiceForEvent('error')).then(audioPath => {
          if (audioPath && existsSync(audioPath) && ws.readyState === 1) {
            const mime = audioPath.endsWith('.wav') ? 'audio/wav' : 'audio/mpeg';
            ws.send(JSON.stringify({ type: 'audio', data: readFileSync(audioPath).toString('base64'), mime, sessionId }));
          }
        }).catch(() => {})
          .finally(() => {
            if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'done', sessionId }));
          });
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

httpServer.listen(HTTP_PORT, security.bindHost, () => {
  const startHttps = () => {
    const httpAccessUrl = security.disableAuth
      ? `http://localhost:${HTTP_PORT}`
      : `http://localhost:${HTTP_PORT}/#access_token=${security.token}`;
    const httpsAccessUrl = security.disableAuth
      ? `https://localhost:${HTTPS_PORT}`
      : `https://localhost:${HTTPS_PORT}/#access_token=${security.token}`;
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
    console.log('');
    if (security.disableAuth) {
      console.log('  Acesso direto ao localhost (sem senha):');
      console.log(`  ${httpAccessUrl}`);
      if (httpsServer) console.log(`  ${httpsAccessUrl}`);
    } else {
      console.log('  Acesso protegido — abra uma destas URLs:');
      console.log(`  ${httpAccessUrl}`);
      if (httpsServer) console.log(`  ${httpsAccessUrl}`);
    }
    console.log(`  Rede: ${security.allowLan ? `ATIVA em ${security.bindHost}` : 'desativada (somente este computador)'}`);
    if (!security.disableAuth && security.tokenGenerated) {
      console.log('  O código muda a cada reinício. Defina SAMUEL_LOCAL_AUTH_TOKEN para mantê-lo fixo.');
    }
    if (httpsServer) {
      console.log('');
      console.log('  1. Abra: https://localhost:5443');
      console.log('  2. Chrome: "Avançado" → "Ir para localhost (não seguro)"');
      console.log('  3. Isso só precisa fazer uma vez!');
    }
    console.log('');
  };

  if (httpsServer) {
    httpsServer.listen(HTTPS_PORT, security.bindHost, startHttps);
  } else {
    startHttps();
  }
});
