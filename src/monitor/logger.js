/**
 * Monitor de Logs Inteligentes
 * Logs estruturados com níveis, persistência em SQLite e detecção de processos suspeitos
 */

import { redactSecrets } from '../security/httpSecurity.js';

const LEVELS = { DEBUG: 0, INFO: 1, WARN: 2, ALERT: 3, ERROR: 4 };

const COLORS = {
  DEBUG: '\x1b[37m',
  INFO:  '\x1b[36m',
  WARN:  '\x1b[33m',
  ALERT: '\x1b[35m',
  ERROR: '\x1b[31m',
  RESET: '\x1b[0m',
};

// Palavras-chave de processos conhecidos como maliciosos ou suspeitos
const SUSPICIOUS_KEYWORDS = [
  'keylogger', 'ratclient', 'njrat', 'darkcomet', 'nanocore', 'asyncrat',
  'xmrig', 'cgminer', 'minerd', 'cryptominer',
  'mimikatz', 'pwdump', 'hashdump', 'lsass_dump',
  'netcat', 'ncat', 'revshell',
  'ransomware', 'locker', 'cryptolocker',
];

// Processos legítimos que consomem CPU acima do esperado (threshold %)
const HIGH_CPU_THRESHOLD = 85;

let _db = null;
let _broadcast = null;
let _minLevel = LEVELS.INFO;

/** Injeta dependências após inicialização do banco */
export function initLogger(db, broadcastFn, minLevel = 'INFO') {
  _db = db;
  _broadcast = broadcastFn;
  _minLevel = LEVELS[minLevel] ?? LEVELS.INFO;
}

function writeLog(level, module, message, data = null) {
  if ((LEVELS[level] ?? 0) < _minLevel) return;

  const ts  = Date.now();
  const iso = new Date(ts).toISOString().slice(11, 19); // HH:MM:SS
  const c   = COLORS[level] || '';
  const r   = COLORS.RESET;

  const safeMessage = redactSecrets(String(message ?? ''));
  const safeData = data == null ? null : redactSecrets(data);

  const extra = safeData ? ` ${typeof safeData === 'object' ? JSON.stringify(safeData) : safeData}` : '';
  console.log(`${c}[${level.padEnd(5)}]${r} ${iso} [${module}]${r} ${safeMessage}${extra}`);

  if (_db) {
    try {
      _db.run(
        'INSERT INTO logs (level, module, message, data, timestamp) VALUES (?, ?, ?, ?, ?)',
        [level, module, safeMessage, safeData ? JSON.stringify(safeData) : null, ts]
      );
    } catch { /* evita loop infinito se o banco falhar */ }
  }

  // Notificação em tempo real via WebSocket apenas para ALERT e ERROR
  if (_broadcast && (level === 'ALERT' || level === 'ERROR')) {
    _broadcast({ type: 'log_alert', level, module, message: safeMessage, data: safeData, timestamp: ts });
  }
}

export const logger = {
  debug: (module, msg, data) => writeLog('DEBUG', module, msg, data),
  info:  (module, msg, data) => writeLog('INFO',  module, msg, data),
  warn:  (module, msg, data) => writeLog('WARN',  module, msg, data),
  alert: (module, msg, data) => writeLog('ALERT', module, msg, data),
  error: (module, msg, data) => writeLog('ERROR', module, msg, data),
};

/**
 * Analisa lista de processos e sinaliza atividade suspeita.
 * @param {Array<{name:string, pid:number, cpu?:number, mem?:number}>} processList
 * @returns {Array} processos suspeitos encontrados
 */
export function scanProcesses(processList) {
  const suspicious = [];

  for (const proc of processList) {
    const name = (proc.name || '').toLowerCase();

    const matchedKw = SUSPICIOUS_KEYWORDS.find(kw => name.includes(kw));
    if (matchedKw) {
      suspicious.push({ ...proc, reason: `nome suspeito: "${matchedKw}"` });
      continue;
    }

    if (typeof proc.cpu === 'number' && proc.cpu > HIGH_CPU_THRESHOLD) {
      suspicious.push({ ...proc, reason: `CPU alta: ${proc.cpu}%` });
    }
  }

  if (suspicious.length > 0) {
    logger.alert('monitor', `${suspicious.length} processo(s) suspeito(s) detectado(s)`, suspicious);
  } else {
    logger.debug('monitor', `Varredura concluída — ${processList.length} processos analisados, nenhum suspeito`);
  }

  return suspicious;
}

/** Retorna logs recentes do banco */
export function getRecentLogs(limit = 200, levelFilter = null) {
  if (!_db) return [];
  try {
    const stmt = levelFilter
      ? _db.prepare('SELECT id, level, module, message, data, timestamp FROM logs WHERE level = ? ORDER BY timestamp DESC LIMIT ?')
      : _db.prepare('SELECT id, level, module, message, data, timestamp FROM logs ORDER BY timestamp DESC LIMIT ?');

    levelFilter ? stmt.bind([levelFilter, limit]) : stmt.bind([limit]);

    const rows = [];
    while (stmt.step()) rows.push(stmt.getAsObject());
    stmt.free();
    return rows.reverse();
  } catch { return []; }
}

/** Retorna apenas alertas e erros recentes */
export function getAlerts(limit = 50) {
  if (!_db) return [];
  try {
    const stmt = _db.prepare(
      "SELECT id, level, module, message, data, timestamp FROM logs WHERE level IN ('ALERT','ERROR') ORDER BY timestamp DESC LIMIT ?"
    );
    stmt.bind([limit]);
    const rows = [];
    while (stmt.step()) rows.push(stmt.getAsObject());
    stmt.free();
    return rows.reverse();
  } catch { return []; }
}
