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
import { initMemory, facts, settings, getDb } from './memory/index.js';
import { loadTools }                    from './tools/loader.js';
import { runPipeline }                  from './pipeline/index.js';
import { generateTTS, listVoices, saveCloneRef, xttsAvailable, cloneRefExists } from './tts/index.js';
import { listProviders }               from './llm/router.js';
import { initLogger, logger, getRecentLogs, getAlerts, scanProcesses } from './monitor/logger.js';
import { initLearning, getInsights, getDailySummary, predictNextTool } from './learning/index.js';
import { initProactive, getProactiveLog }   from './proactive/scheduler.js';
import { triggerSessionSummary }            from './pipeline/summarize.js';
import { initCache, getCacheStats }         from './pipeline/responseCache.js';

const execAsync = promisify(exec);

// ─── Setup ────────────────────────────────────────────
loadEnv();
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

// ─── Inicializa serviços ───────────────────────────────
await initMemory();
console.log('🧠 Memória inicializada.');

// Broadcast global para alertas do logger (preenchido após criação do WS)
let _globalBroadcast = null;
initLogger(getDb(), (msg) => { if (_globalBroadcast) _globalBroadcast(msg); });
initLearning(getDb());
initCache(getDb());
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

  // Providers ativos
  if (path === '/api/providers') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(listProviders()));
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

  // Broadcast global: envia para todos os clientes conectados
  _globalBroadcast = (msg) => {
    const payload = JSON.stringify(msg);
    wss.clients.forEach(client => {
      if (client.readyState === 1) client.send(payload);
    });
  };

  // Inicia agendador proativo agora que o broadcast está disponível
  initProactive(getDb(), _globalBroadcast);

  wss.on('connection', (ws) => {
    const sessionId = `s_${Date.now()}`;

    ws.send(JSON.stringify({
      type: 'welcome',
      message: `Olá! Sou o ${NAME}. Como posso te ajudar?`,
      sessionId,
    }));

    // STT ativo por sessão (evita gravações simultâneas)
    let sttProcess = null;

    ws.on('message', async (raw) => {
      let data;
      try { data = JSON.parse(raw.toString()); } catch { return; }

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

        sttProcess = spawn('py', [whisperScript, device, threshold, model]);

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

      if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'thinking', sessionId }));

      try {
        const result = await runPipeline({
          userMessage: data.message,
          sessionId,
          tools,
          voice: data.voice || process.env.TTS_VOICE || 'jarvis',
          onUpdate:      (u) => { if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'update', ...u })); },
          onStreamToken: (t) => { if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'stream_token', token: t })); },
        });

        if (ws.readyState === 1) {
          ws.send(JSON.stringify({
            type: 'response',
            message: result.message,
            toolsUsed: result.toolsUsed || [],
            sessionId,
          }));
        }

        // TTS neural assíncrono
        generateTTS(result.message, data.voice).then(audioPath => {
          if (audioPath && existsSync(audioPath) && ws.readyState === 1) {
            const mime = audioPath.endsWith('.wav') ? 'audio/wav' : 'audio/mpeg';
            ws.send(JSON.stringify({
              type: 'audio',
              data: readFileSync(audioPath).toString('base64'),
              mime,
              sessionId,
            }));
          }
        }).catch(() => {});

      } catch (err) {
        console.error('Pipeline:', err.message);
        if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'error', message: 'Erro interno.', sessionId }));
      }
    });

    ws.on('close', () => {
      // Para o microfone se estiver ativo
      if (sttProcess) { try { sttProcess.kill(); } catch { /* ok */ } }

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
