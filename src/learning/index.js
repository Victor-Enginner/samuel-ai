/**
 * Módulo de Aprendizado Contínuo
 * Rastreia padrões de uso, prevê necessidades de recursos e gera insights
 */

let _db = null;

export function initLearning(db) {
  _db = db;
}

/**
 * Registra um evento de uso no banco.
 * @param {'tool_used'|'stage_timing'|'pipeline_run'|'error'} type
 * @param {Object} data - payload livre serializado em JSON
 */
export function trackEvent(type, data = {}) {
  if (!_db) return;
  const now = new Date();
  try {
    _db.run(
      'INSERT INTO usage_events (type, data, hour, weekday, timestamp) VALUES (?, ?, ?, ?, ?)',
      [type, JSON.stringify(data), now.getHours(), now.getDay(), Date.now()]
    );
  } catch { /* silencia falhas de rastreamento */ }
}

/** Lê todos os eventos recentes e processa em JS (sql.js sem json_extract) */
function loadEvents(limit = 2000) {
  if (!_db) return [];
  try {
    const stmt = _db.prepare(
      'SELECT type, data, hour, weekday, timestamp FROM usage_events ORDER BY timestamp DESC LIMIT ?'
    );
    stmt.bind([limit]);
    const rows = [];
    while (stmt.step()) {
      const r = stmt.getAsObject();
      try { r.parsed = JSON.parse(r.data || '{}'); } catch { r.parsed = {}; }
      rows.push(r);
    }
    stmt.free();
    return rows;
  } catch { return []; }
}

/**
 * Gera insights baseados no histórico de uso.
 * @returns {string[]} lista de frases de insight em PT-BR
 */
export function getInsights() {
  const events = loadEvents();
  if (events.length < 5) return [];

  const toolCount  = {};
  const hourCount  = {};
  const stageMs    = {};
  const errorCount = {};
  let totalRuns    = 0;

  for (const e of events) {
    hourCount[e.hour] = (hourCount[e.hour] || 0) + 1;

    if (e.type === 'tool_used' && e.parsed.tool) {
      toolCount[e.parsed.tool] = (toolCount[e.parsed.tool] || 0) + 1;
    }

    if (e.type === 'stage_timing' && e.parsed.stage && e.parsed.ms) {
      if (!stageMs[e.parsed.stage]) stageMs[e.parsed.stage] = [];
      stageMs[e.parsed.stage].push(Number(e.parsed.ms));
    }

    if (e.type === 'pipeline_run') totalRuns++;

    if (e.type === 'error' && e.parsed.stage) {
      errorCount[e.parsed.stage] = (errorCount[e.parsed.stage] || 0) + 1;
    }
  }

  const insights = [];

  // Top ferramentas
  const topTools = Object.entries(toolCount)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([t, n]) => `${t} (${n}x)`);
  if (topTools.length > 0) {
    insights.push(`Ferramentas mais usadas: ${topTools.join(', ')}`);
  }

  // Horários de pico
  const peakHours = Object.entries(hourCount)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([h]) => `${h}h`);
  if (peakHours.length > 0) {
    insights.push(`Horários de maior uso: ${peakHours.join(' e ')}`);
  }

  // Estágio mais lento
  const slowest = Object.entries(stageMs)
    .map(([stage, times]) => ({
      stage,
      avg: Math.round(times.reduce((a, b) => a + b, 0) / times.length),
    }))
    .filter(s => s.avg > 1000)
    .sort((a, b) => b.avg - a.avg)[0];
  if (slowest) {
    insights.push(`Estágio mais lento: ${slowest.stage} (média ${slowest.avg}ms)`);
  }

  // Estágio com mais erros
  const mostErrors = Object.entries(errorCount)
    .sort((a, b) => b[1] - a[1])[0];
  if (mostErrors && mostErrors[1] >= 3) {
    insights.push(`Estágio com mais falhas: ${mostErrors[0]} (${mostErrors[1]} erros)`);
  }

  if (totalRuns > 0) {
    insights.push(`Total de execuções rastreadas: ${totalRuns}`);
  }

  return insights;
}

/**
 * Prevê qual ferramenta o usuário provavelmente vai usar no horário atual.
 * @returns {string|null}
 */
export function predictNextTool() {
  const events = loadEvents(500);
  const hour   = new Date().getHours();

  const toolAtHour = {};
  for (const e of events) {
    if (e.type === 'tool_used' && e.parsed.tool && Number(e.hour) === hour) {
      toolAtHour[e.parsed.tool] = (toolAtHour[e.parsed.tool] || 0) + 1;
    }
  }

  const top = Object.entries(toolAtHour).sort((a, b) => b[1] - a[1])[0];
  return top ? top[0] : null;
}

/**
 * Retorna resumo de uso das últimas 24h para diagnóstico.
 */
export function getDailySummary() {
  const cutoff = Date.now() - 86_400_000;
  const events = loadEvents(5000).filter(e => Number(e.timestamp) > cutoff);

  const byType = {};
  for (const e of events) {
    byType[e.type] = (byType[e.type] || 0) + 1;
  }

  return { total: events.length, byType, insights: getInsights() };
}

// ─── Evolução 6: Detecção de padrões repetitivos ──────────────────────────────

/**
 * Agrupa eventos tool_used em "runs" usando os eventos pipeline_run como delimitadores.
 * Cada run é um array de tool names executadas naquele pipeline.
 */
function buildToolRuns(limit = 3000) {
  const events = loadEvents(limit);
  const runs   = [];
  let   current = [];

  // Percorre do mais antigo ao mais recente (loadEvents retorna DESC, precisamos ASC)
  for (const e of events.reverse()) {
    if (e.type === 'pipeline_run') {
      if (current.length > 0) {
        runs.push(current);
        current = [];
      }
    } else if (e.type === 'tool_used' && e.parsed.tool) {
      current.push(e.parsed.tool);
    }
  }
  if (current.length > 0) runs.push(current);

  return runs;
}

/**
 * Detecta padrões de tools repetidos 3+ vezes que ainda não têm skill sugerida.
 * Retorna array de { pattern, count, suggestion } ordenado por frequência.
 */
export function detectRepetitivePatterns() {
  if (!_db) return [];

  const runs    = buildToolRuns();
  const counts  = {};

  for (const run of runs) {
    if (run.length < 2) continue;
    // Gera assinatura da sequência completa e de pares adjacentes
    const sigs = new Set();
    sigs.add(run.join('+'));
    for (let i = 0; i < run.length - 1; i++) {
      sigs.add(`${run[i]}+${run[i + 1]}`);
    }
    for (const sig of sigs) {
      counts[sig] = (counts[sig] || 0) + 1;
    }
  }

  // Filtra padrões com 3+ ocorrências
  const candidates = Object.entries(counts)
    .filter(([, n]) => n >= 3)
    .sort((a, b) => b[1] - a[1]);

  // Descarta padrões que já foram sugeridos
  const suggested = getSuggestedPatterns();

  return candidates
    .filter(([sig]) => !suggested.has(sig))
    .map(([sig, count]) => ({
      pattern:    sig,
      tools:      sig.split('+'),
      count,
      suggestion: `Criar skill que executa automaticamente: ${sig.replace(/\+/g, ' → ')}`,
    }));
}

/** Retorna Set de padrões que já foram sugeridos ao usuário */
function getSuggestedPatterns() {
  if (!_db) return new Set();
  try {
    const stmt = _db.prepare('SELECT pattern FROM skill_suggestions');
    const rows = [];
    while (stmt.step()) rows.push(stmt.getAsObject());
    stmt.free();
    return new Set(rows.map(r => r.pattern));
  } catch { return new Set(); }
}

/** Marca padrão como sugerido para não repetir */
export function markPatternSuggested(pattern) {
  if (!_db) return;
  try {
    _db.run(
      'INSERT OR IGNORE INTO skill_suggestions (pattern, timestamp) VALUES (?, ?)',
      [pattern, Date.now()]
    );
  } catch { /* silencia */ }
}
