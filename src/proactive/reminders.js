/**
 * Motor de Agendamentos e Lembretes
 *
 * Verifica o banco a cada 30 segundos.
 * Quando um agendamento dispara: envia notificação, fala via TTS e/ou envia mensagem ao chat.
 * 100% local — não precisa de internet.
 */

import { schedules } from '../memory/index.js';
import { exec }      from 'child_process';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname  = dirname(fileURLToPath(import.meta.url));
const SKILLS_DIR = join(__dirname, '..', 'tools', 'python-skills');

const CHECK_INTERVAL_MS = 30_000;

let _broadcast  = null;   // função que envia mensagem ao WebSocket
let _interval   = null;
let _generateTTS = null;  // injetado para não criar dependência circular

export function initReminders(broadcastFn, ttsFn) {
  _broadcast   = broadcastFn;
  _generateTTS = ttsFn;
  _interval    = setInterval(checkDue, CHECK_INTERVAL_MS);
  // Checagem imediata 5s após boot
  setTimeout(checkDue, 5_000);
  console.log('[reminders] motor de agendamentos iniciado');
}

export function stopReminders() {
  if (_interval) { clearInterval(_interval); _interval = null; }
}

// ─── Verificação de agendamentos ──────────────────────────────────────────────

async function checkDue() {
  let due;
  try { due = schedules.getDue(); } catch { return; }
  if (!due || due.length === 0) return;

  for (const sched of due) {
    try {
      const payload = JSON.parse(sched.payload || '{}');
      await fireSchedule(sched, payload);
      schedules.markRan(sched.id, !!sched.repeat);
    } catch (err) {
      console.warn(`[reminders] erro ao disparar #${sched.id}: ${err.message}`);
    }
  }
}

async function fireSchedule(sched, payload) {
  const message = payload.message || sched.label;
  const type    = sched.action_type || 'notify';

  console.log(`[reminders] disparando "${sched.label}" (tipo=${type})`);

  // 0. Ação de TOOL agendada — executa a ferramenta associada ao lembrete
  //    (ex.: rotina diária do canal dark). Tolerante a falhas: o lembrete
  //    continua disparando mesmo se a tool falhar.
  if (payload.actionTool) {
    try {
      const { executeTool } = await import('../tools/executor.js');
      console.log(`[reminders] executando tool agendada: ${payload.actionTool}`, payload.actionArgs || {});
      const result = await executeTool(payload.actionTool, payload.actionArgs || {});
      if (result?.error) {
        console.warn(`[reminders] tool agendada "${payload.actionTool}" falhou: ${result.error}`);
      } else {
        // Resultado da tool vira a mensagem do lembrete (se a tool não definiu uma)
        const toolMsg = result.message || result.summary;
        if (toolMsg && !payload.message) {
          payload.message = String(toolMsg).slice(0, 300);
        }
      }
    } catch (err) {
      console.warn(`[reminders] erro ao executar tool agendada: ${err.message}`);
    }
  }

  // 1. Notificação nativa do Windows
  if (type === 'notify' || type === 'all') {
    sendWindowsNotification('Samuel AI — Lembrete', message);
  }

  // 2. Fala via TTS
  if ((type === 'tts' || type === 'all') && _generateTTS) {
    try { await _generateTTS(message); } catch { /* silencia falha de TTS */ }
  }

  // 3. Mensagem no chat (UI)
  if (_broadcast) {
    _broadcast({
      type:    'reminder',
      id:      sched.id,
      label:   sched.label,
      message,
      repeat:  !!sched.repeat,
    });
  }
}

// ─── Notificação Windows ──────────────────────────────────────────────────────

function sendWindowsNotification(title, body) {
  const notifyPy = join(SKILLS_DIR, 'send_notification.py');
  const argsJson = JSON.stringify({ title, message: body }).replace(/"/g, '\\"');

  for (const py of ['python', 'py', 'python3']) {
    try {
      exec(`${py} "${notifyPy}" "${argsJson}"`, { timeout: 8000 }, (err) => {
        if (err) _psFallback(title, body);
      });
      return;
    } catch { /* tenta próximo */ }
  }
  _psFallback(title, body);
}

function _psFallback(title, body) {
  const safe = s => s.replace(/'/g, '').slice(0, 120);
  const ps   = `
[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType=WindowsRuntime]|Out-Null
$t=[Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent(1)
$t.GetElementsByTagName('text')[0].AppendChild($t.CreateTextNode('${safe(title)}'))|Out-Null
$t.GetElementsByTagName('text')[1].AppendChild($t.CreateTextNode('${safe(body)}'))|Out-Null
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('Samuel AI').Show([Windows.UI.Notifications.ToastNotification]::new($t))
`.trim();
  exec(`powershell -Command "${ps}"`, { timeout: 8000 });
}

// ─── Helpers para parsear linguagem natural de horário ───────────────────────

/**
 * Converte expressão de tempo em PT-BR para timestamp Unix (ms).
 * Exemplos:
 *   "em 10 minutos"       → now + 10min
 *   "às 20h"              → hoje às 20:00
 *   "amanhã às 8h"        → amanhã às 8:00
 *   "todo dia às 20h"     → null (cron, não timestamp)
 */
export function parseScheduleExpression(text) {
  const t    = text.toLowerCase().trim();
  const now  = new Date();
  let runAt  = null;
  let repeat = false;
  let cron   = null;

  // "em X minutos"
  const minMatch = t.match(/em\s+(\d+)\s+minutos?/);
  if (minMatch) {
    runAt = Date.now() + parseInt(minMatch[1]) * 60_000;
    return { runAt, repeat, cron };
  }

  // "em X horas"
  const hrMatch = t.match(/em\s+(\d+)\s+horas?/);
  if (hrMatch) {
    runAt = Date.now() + parseInt(hrMatch[1]) * 3_600_000;
    return { runAt, repeat, cron };
  }

  // "amanhã às Xh" ou "amanhã às X:YY"
  const amanhaMatch = t.match(/amanh[aã]\s+(?:às?\s+)?(\d{1,2})(?::(\d{2}))?h?/);
  if (amanhaMatch) {
    const d = new Date(now);
    d.setDate(d.getDate() + 1);
    d.setHours(parseInt(amanhaMatch[1]), parseInt(amanhaMatch[2] || '0'), 0, 0);
    return { runAt: d.getTime(), repeat: false, cron: null };
  }

  // "todo dia às Xh" / "todos os dias às X"
  const todoMatch = t.match(/todo[s]?\s+(?:os\s+)?dias?\s+(?:às?\s+)?(\d{1,2})(?::(\d{2}))?h?/);
  if (todoMatch) {
    const h = parseInt(todoMatch[1]);
    const m = parseInt(todoMatch[2] || '0');
    cron   = `${m} ${h} * * *`;
    repeat = true;
    // Próxima ocorrência
    const next = new Date(now);
    next.setHours(h, m, 0, 0);
    if (next <= now) next.setDate(next.getDate() + 1);
    return { runAt: next.getTime(), repeat, cron };
  }

  // "às Xh" / "às X:YY" (hoje ou amanhã se já passou)
  const hojeMatch = t.match(/(?:às?\s+)?(\d{1,2})(?::(\d{2}))?h(?:\s|$)/);
  if (hojeMatch) {
    const d = new Date(now);
    d.setHours(parseInt(hojeMatch[1]), parseInt(hojeMatch[2] || '0'), 0, 0);
    if (d <= now) d.setDate(d.getDate() + 1);
    return { runAt: d.getTime(), repeat: false, cron: null };
  }

  return { runAt: null, repeat: false, cron: null };
}
