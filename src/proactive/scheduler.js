/**
 * Agendador Proativo — Push-mode
 * Roda em background verificando padrões de uso por hora/dia da semana.
 * Quando detecta que o usuário "costuma" usar uma ferramenta neste horário,
 * envia uma notificação nativa do Windows — sem chamar o LLM.
 */

import { exec } from 'child_process';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SKILLS_DIR = join(__dirname, '..', 'tools', 'python-skills');

// Intervalo de checagem: 5 minutos
const CHECK_INTERVAL_MS = 5 * 60 * 1000;

// Mínimo de ocorrências para considerar padrão confiável
const MIN_OCCURRENCES = 3;

// Confiança mínima (ocorrências neste slot / total de runs no slot)
const MIN_CONFIDENCE = 0.4;

// Cooldown entre notificações da mesma tool: 2 horas
const COOLDOWN_MS = 2 * 60 * 60 * 1000;

// Mensagens amigáveis por tool
const TOOL_MESSAGES = {
  open_youtube:   { title: 'Samuel AI', body: 'Você costuma abrir o YouTube agora. Quer que eu abra?' },
  open_spotify:   { title: 'Samuel AI', body: 'Hora da música! Quer que eu abra o Spotify?' },
  open_github:    { title: 'Samuel AI', body: 'Você costuma acessar o GitHub neste horário. Abrir?' },
  open_vscode:    { title: 'Samuel AI', body: 'Hora de codar! Quer que eu abra o VS Code?' },
  open_whatsapp:  { title: 'Samuel AI', body: 'Você costuma checar o WhatsApp agora. Abrir?' },
  ram_usage:      { title: 'Samuel AI', body: 'Checagem de RAM programada. Verificando recursos do sistema...' },
  disk_usage:     { title: 'Samuel AI', body: 'Verificação de disco no horário habitual.' },
  browser_search: { title: 'Samuel AI', body: 'Você costuma fazer buscas neste horário. Precisa de alguma coisa?' },
};

let _db        = null;
let _broadcast = null;
let _interval  = null;
const _lastNotified = {}; // tool → timestamp da última notificação

export function initProactive(db, broadcastFn) {
  _db        = db;
  _broadcast = broadcastFn;
  _interval  = setInterval(checkAndNotify, CHECK_INTERVAL_MS);
  // Checagem imediata 30s após boot (dá tempo do servidor subir)
  setTimeout(checkAndNotify, 30_000);
}

export function stopProactive() {
  if (_interval) { clearInterval(_interval); _interval = null; }
}

// ─── Lógica principal ─────────────────────────────────────────────────────────

function checkAndNotify() {
  if (!_db) return;

  const now     = new Date();
  const hour    = now.getHours();
  const weekday = now.getDay();

  try {
    // Carrega eventos do último mês para ter base estatística
    const cutoff = Date.now() - 30 * 86_400_000;
    const stmt   = _db.prepare(
      'SELECT type, data, hour, weekday FROM usage_events WHERE timestamp > ? ORDER BY timestamp DESC LIMIT 5000'
    );
    stmt.bind([cutoff]);
    const rows = [];
    while (stmt.step()) {
      const r = stmt.getAsObject();
      try { r.parsed = JSON.parse(r.data || '{}'); } catch { r.parsed = {}; }
      rows.push(r);
    }
    stmt.free();

    // Conta total de pipeline_runs neste slot hora+dia
    const totalRunsAtSlot = rows.filter(
      r => r.type === 'pipeline_run' && Number(r.hour) === hour && Number(r.weekday) === weekday
    ).length;

    if (totalRunsAtSlot < MIN_OCCURRENCES) return; // dados insuficientes

    // Conta usos de cada tool neste slot
    const toolAtSlot = {};
    for (const r of rows) {
      if (r.type !== 'tool_used') continue;
      if (Number(r.hour) !== hour || Number(r.weekday) !== weekday) continue;
      const tool = r.parsed.tool;
      if (tool) toolAtSlot[tool] = (toolAtSlot[tool] || 0) + 1;
    }

    // Filtra tools com confiança suficiente
    const candidates = Object.entries(toolAtSlot)
      .map(([tool, count]) => ({ tool, count, confidence: count / totalRunsAtSlot }))
      .filter(c => c.count >= MIN_OCCURRENCES && c.confidence >= MIN_CONFIDENCE)
      .sort((a, b) => b.confidence - a.confidence);

    if (candidates.length === 0) return;

    // Pega a tool mais provável e verifica cooldown
    const best = candidates[0];
    const lastTs = _lastNotified[best.tool] || 0;
    if (Date.now() - lastTs < COOLDOWN_MS) return;

    // Dispara notificação
    const msg = TOOL_MESSAGES[best.tool] || {
      title: 'Samuel AI',
      body:  `Você costuma usar "${best.tool}" agora (${Math.round(best.confidence * 100)}% das vezes).`,
    };

    sendWindowsNotification(msg.title, msg.body);
    _lastNotified[best.tool] = Date.now();

    // Registra no banco
    _db.run(
      'INSERT INTO proactive_log (tool, hour, weekday, timestamp) VALUES (?, ?, ?, ?)',
      [best.tool, hour, weekday, Date.now()]
    );

    // Avisa a UI via WebSocket também
    if (_broadcast) {
      _broadcast({
        type:       'proactive_suggestion',
        tool:       best.tool,
        message:    msg.body,
        confidence: best.confidence,
        hour,
        weekday,
      });
    }

    console.log(`[proactive] notificação enviada: ${best.tool} (${Math.round(best.confidence * 100)}%)`);

  } catch (err) {
    console.warn(`[proactive] erro na checagem: ${err.message}`);
  }
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function sendWindowsNotification(title, body) {
  const scriptPath = join(SKILLS_DIR, 'send_notification.py');
  const argsJson   = JSON.stringify({ title, message: body }).replace(/"/g, '\\"');

  // Tenta Python — se não tiver, usa PowerShell direto
  for (const py of ['python', 'py', 'python3']) {
    try {
      exec(`${py} "${scriptPath}" "${argsJson}"`, { timeout: 8000 }, (err) => {
        if (!err) return;
        // Fallback PowerShell puro
        fallbackPowerShellNotification(title, body);
      });
      return;
    } catch { /* tenta próximo */ }
  }
  fallbackPowerShellNotification(title, body);
}

function fallbackPowerShellNotification(title, body) {
  const ps = `
[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType=WindowsRuntime]|Out-Null
$t=[Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent(1)
$t.GetElementsByTagName('text')[0].AppendChild($t.CreateTextNode('${title.replace(/'/g, '')}'))|Out-Null
$t.GetElementsByTagName('text')[1].AppendChild($t.CreateTextNode('${body.replace(/'/g, '')}'))|Out-Null
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('Samuel AI').Show([Windows.UI.Notifications.ToastNotification]::new($t))
`.trim();
  exec(`powershell -Command "${ps}"`, { timeout: 8000 });
}

/** Retorna log de notificações proativas recentes */
export function getProactiveLog(limit = 50) {
  if (!_db) return [];
  try {
    const stmt = _db.prepare(
      'SELECT tool, hour, weekday, timestamp FROM proactive_log ORDER BY timestamp DESC LIMIT ?'
    );
    stmt.bind([limit]);
    const rows = [];
    while (stmt.step()) rows.push(stmt.getAsObject());
    stmt.free();
    return rows;
  } catch { return []; }
}
