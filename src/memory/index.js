/**
 * Kernel Palace — Sistema de Memória Persistente
 * 3 camadas: Facts, History, Sessions
 * Banco SQLite via sql.js (WebAssembly — sem compilação nativa)
 */

import { isAssistantNameAsUser } from '../system/nameGuard.js';
import { embed, topK, topKWithDecay } from './embeddings.js';
import { createRequire } from 'module';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..', '..');
const DB_PATH = join(ROOT, 'data', 'samuel.db');

let db;
let SQL;

/** Persiste o banco em disco */
function persist() {
  const data = db.export();
  writeFileSync(DB_PATH, Buffer.from(data));
}

/**
 * Remove histórico excedente para controlar o tamanho do banco.
 * - Mensagens com mais de 30 dias: remove se a sessão tiver mais de 100 msgs
 * - Sessões com mais de 2000 mensagens: mantém só as 500 mais recentes
 * Executado uma vez no startup, não afeta o uso em tempo real.
 */
function _pruneOldHistory() {
  if (!db) return;
  try {
    const THIRTY_DAYS_AGO = Math.floor((Date.now() / 1000)) - (30 * 24 * 3600);
    const MAX_PER_SESSION = 2000;
    const KEEP_PER_SESSION = 500;

    // Remove mensagens com mais de 30 dias de sessões grandes
    db.run(`
      DELETE FROM history
      WHERE timestamp < ?
        AND session_id IN (
          SELECT session_id FROM history
          GROUP BY session_id HAVING COUNT(*) > 100
        )
    `, [THIRTY_DAYS_AGO]);

    // Para cada sessão com mais de MAX_PER_SESSION msgs, mantém só as KEEP mais recentes
    const bigSessions = db.exec(`
      SELECT session_id FROM history
      GROUP BY session_id HAVING COUNT(*) > ${MAX_PER_SESSION}
    `);

    if (bigSessions.length > 0 && bigSessions[0].values) {
      for (const [sid] of bigSessions[0].values) {
        db.run(`
          DELETE FROM history
          WHERE session_id = ?
            AND id NOT IN (
              SELECT id FROM history WHERE session_id = ?
              ORDER BY id DESC LIMIT ${KEEP_PER_SESSION}
            )
        `, [sid, sid]);
      }
    }

    // Limpa logs antigos (mais de 7 dias)
    const SEVEN_DAYS_AGO_MS = Date.now() - (7 * 24 * 3600 * 1000);
    db.run('DELETE FROM logs WHERE timestamp < ?', [SEVEN_DAYS_AGO_MS]);

    persist();
  } catch (err) {
    console.warn('[memory] prune falhou (não crítico):', err.message?.slice(0, 60));
  }
}

/** Inicializa o banco e cria as tabelas */
export async function initMemory() {
  const dataDir = join(ROOT, 'data');
  if (!existsSync(dataDir)) mkdirSync(dataDir, { recursive: true });

  // Carrega sql.js
  const initSqlJs = require('sql.js');
  SQL = await initSqlJs();

  // Carrega banco existente ou cria novo
  if (existsSync(DB_PATH)) {
    const fileBuffer = readFileSync(DB_PATH);
    db = new SQL.Database(fileBuffer);
  } else {
    db = new SQL.Database();
  }

  // Cria tabelas
  db.run(`
    CREATE TABLE IF NOT EXISTS user_settings (
      key   TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at INTEGER DEFAULT (strftime('%s','now'))
    );

    CREATE TABLE IF NOT EXISTS fact_embeddings (
      fact_key  TEXT PRIMARY KEY,
      embedding TEXT NOT NULL,
      updated_at INTEGER DEFAULT (strftime('%s','now'))
    );

    CREATE TABLE IF NOT EXISTS facts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      key TEXT NOT NULL UNIQUE,
      value TEXT NOT NULL,
      created_at INTEGER DEFAULT (strftime('%s','now')),
      updated_at INTEGER DEFAULT (strftime('%s','now'))
    );

    CREATE TABLE IF NOT EXISTS history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      timestamp INTEGER DEFAULT (strftime('%s','now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id TEXT NOT NULL,
      key TEXT NOT NULL,
      value TEXT NOT NULL,
      timestamp INTEGER DEFAULT (strftime('%s','now')),
      UNIQUE(session_id, key)
    );

    CREATE TABLE IF NOT EXISTS logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      level TEXT NOT NULL,
      module TEXT NOT NULL,
      message TEXT NOT NULL,
      data TEXT,
      timestamp INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS usage_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL,
      data TEXT,
      hour INTEGER,
      weekday INTEGER,
      timestamp INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS feedback (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id TEXT,
      rating INTEGER,
      message_preview TEXT,
      emotion TEXT,
      timestamp INTEGER DEFAULT (strftime('%s','now') * 1000)
    );

    CREATE TABLE IF NOT EXISTS skill_suggestions (
      pattern   TEXT PRIMARY KEY,
      timestamp INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS proactive_log (
      id        INTEGER PRIMARY KEY AUTOINCREMENT,
      tool      TEXT NOT NULL,
      hour      INTEGER NOT NULL,
      weekday   INTEGER NOT NULL,
      timestamp INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS response_cache (
      id                INTEGER PRIMARY KEY AUTOINCREMENT,
      message_norm      TEXT NOT NULL,
      message_embedding TEXT NOT NULL,
      response          TEXT NOT NULL,
      hit_count         INTEGER DEFAULT 0,
      created_at        INTEGER NOT NULL,
      expires_at        INTEGER NOT NULL
    );

    -- Projetos/contextos de trabalho
    CREATE TABLE IF NOT EXISTS projects (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      name        TEXT NOT NULL UNIQUE,
      description TEXT,
      active      INTEGER DEFAULT 0,
      created_at  INTEGER DEFAULT (strftime('%s','now')),
      updated_at  INTEGER DEFAULT (strftime('%s','now'))
    );

    -- Fatos por projeto (sobrepõe a tabela facts global)
    CREATE TABLE IF NOT EXISTS project_facts (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id INTEGER NOT NULL,
      key        TEXT NOT NULL,
      value      TEXT NOT NULL,
      created_at INTEGER DEFAULT (strftime('%s','now')),
      updated_at INTEGER DEFAULT (strftime('%s','now')),
      UNIQUE(project_id, key)
    );

    -- Histórico de sessões com título e projeto
    CREATE TABLE IF NOT EXISTS session_meta (
      session_id  TEXT PRIMARY KEY,
      title       TEXT,
      project_id  INTEGER,
      created_at  INTEGER DEFAULT (strftime('%s','now')),
      updated_at  INTEGER DEFAULT (strftime('%s','now'))
    );

    -- Agendamentos e lembretes
    CREATE TABLE IF NOT EXISTS schedules (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      label       TEXT NOT NULL,
      cron        TEXT,
      run_at      INTEGER,
      repeat      INTEGER DEFAULT 0,
      action_type TEXT NOT NULL DEFAULT 'notify',
      payload     TEXT NOT NULL,
      enabled     INTEGER DEFAULT 1,
      last_run    INTEGER,
      created_at  INTEGER DEFAULT (strftime('%s','now'))
    );

    -- Memória EPISÓDICA: o que ACONTECEU (eventos/combinados), consultável por
    -- significado (embedding) + tempo (decaimento). Cap 6/7 do Kerneo.
    -- Separada de facts (semântica) e history (log cru de mensagens).
    CREATE TABLE IF NOT EXISTS episodes (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id  TEXT,
      project_id  INTEGER,
      kind        TEXT DEFAULT 'turn',
      summary     TEXT NOT NULL,
      embedding   TEXT,
      timestamp   INTEGER DEFAULT (strftime('%s','now'))
    );
  `);

  // Índices para buscas frequentes — criados separadamente para não falhar em bancos já existentes
  db.run('CREATE INDEX IF NOT EXISTS idx_facts_key ON facts(key)');
  db.run('CREATE INDEX IF NOT EXISTS idx_facts_updated ON facts(updated_at)');
  db.run('CREATE INDEX IF NOT EXISTS idx_history_session ON history(session_id)');
  db.run('CREATE INDEX IF NOT EXISTS idx_history_ts ON history(timestamp)');
  db.run('CREATE INDEX IF NOT EXISTS idx_cache_expires ON response_cache(expires_at)');
  db.run('CREATE INDEX IF NOT EXISTS idx_usage_events_ts ON usage_events(timestamp)');
  db.run('CREATE INDEX IF NOT EXISTS idx_project_facts_pid ON project_facts(project_id)');
  db.run('CREATE INDEX IF NOT EXISTS idx_session_meta_pid ON session_meta(project_id)');
  db.run('CREATE INDEX IF NOT EXISTS idx_schedules_run_at ON schedules(run_at)');
  db.run('CREATE INDEX IF NOT EXISTS idx_schedules_enabled ON schedules(enabled)');
  db.run('CREATE INDEX IF NOT EXISTS idx_episodes_ts ON episodes(timestamp)');
  db.run('CREATE INDEX IF NOT EXISTS idx_episodes_session ON episodes(session_id)');

  // Limite de memória SQLite — evita crescimento descontrolado em sessões longas
  db.run('PRAGMA cache_size = -51200');   // 50 MB máximo de cache de páginas
  db.run('PRAGMA temp_store = MEMORY');   // tabelas temporárias em RAM (mais rápido)
  db.run('PRAGMA journal_mode = WAL');    // Write-Ahead Log: leituras não bloqueiam escritas
  db.run('PRAGMA synchronous = NORMAL'); // mais rápido que FULL, seguro com WAL

  // Compressão/limpeza de histórico antigo — mantém no máximo 2000 mensagens por sessão
  // Conversas com mais de 30 dias e sessões que excedem 2000 mensagens são comprimidas
  _pruneOldHistory();

  persist();
  console.log(`💾 Banco de dados: ${DB_PATH}`);
  return db;
}

/** Expõe instância bruta do banco para módulos externos (logger, learning) */
export function getDb() { return db; }

/** Executa query e retorna linhas como array de objetos */
function query(sql, params = []) {
  const stmt = db.prepare(sql);
  stmt.bind(params);
  const rows = [];
  while (stmt.step()) {
    rows.push(stmt.getAsObject());
  }
  stmt.free();
  return rows;
}

/** Executa comando sem retorno (INSERT/UPDATE/DELETE) */
function run(sql, params = []) {
  db.run(sql, params);
  persist(); // salva em disco
}

// ─── FACTS ───────────────────────────────────────────────────────────────────

export const facts = {
  set(key, value) {
    const k = key.toLowerCase().trim();
    if (isAssistantNameAsUser(k, value)) return; // "ei Samuel" não é o nome do usuário (ver system/nameGuard.js)
    const existing = query('SELECT id FROM facts WHERE key = ?', [k]);
    if (existing.length > 0) {
      run('UPDATE facts SET value = ?, updated_at = strftime(\'%s\',\'now\') WHERE key = ?', [String(value), k]);
    } else {
      run('INSERT INTO facts (key, value) VALUES (?, ?)', [k, String(value)]);
    }
  },
  get(key) {
    const rows = query('SELECT value FROM facts WHERE key = ?', [key.toLowerCase().trim()]);
    return rows[0]?.value ?? null;
  },
  search(q) {
    return query('SELECT key, value FROM facts WHERE key LIKE ? OR value LIKE ? LIMIT 10', [`%${q}%`, `%${q}%`]);
  },
  list() {
    return query('SELECT key, value FROM facts ORDER BY updated_at DESC');
  },
  delete(key) {
    const k = key.toLowerCase().trim();
    run('DELETE FROM facts WHERE key = ?', [k]);
    run('DELETE FROM fact_embeddings WHERE fact_key = ?', [k]);
  },

  /** Salva fato + embedding (async). Usar no Reflection Stage. */
  async setWithEmbedding(key, value) {
    this.set(key, value);
    try {
      const vec = await embed(`${key}: ${value}`);
      const k   = key.toLowerCase().trim();
      const existing = query('SELECT fact_key FROM fact_embeddings WHERE fact_key = ?', [k]);
      if (existing.length > 0) {
        run('UPDATE fact_embeddings SET embedding = ?, updated_at = strftime(\'%s\',\'now\') WHERE fact_key = ?',
          [JSON.stringify(vec), k]);
      } else {
        run('INSERT INTO fact_embeddings (fact_key, embedding) VALUES (?, ?)', [k, JSON.stringify(vec)]);
      }
    } catch (err) {
      // Embedding falhou — fato ainda foi salvo sem vetor
      console.warn(`  [embeddings] embedding para "${key}" falhou: ${err.message?.slice(0, 60)}`);
    }
  },

  /**
   * Busca semântica com decaimento temporal.
   * Fatos recentes têm peso maior — fatos antigos sem reforço perdem relevância.
   */
  async semanticSearch(queryText, k = 6) {
    const rows = query(`
      SELECT f.key, f.value, f.updated_at, e.embedding
      FROM facts f
      JOIN fact_embeddings e ON e.fact_key = f.key
    `);

    if (rows.length === 0) return this.search(queryText);

    const items = rows.map(r => ({
      key:        r.key,
      value:      r.value,
      updated_at: r.updated_at,          // Unix seconds — usado pelo decaimento
      embedding:  JSON.parse(r.embedding),
    }));

    const results = await topKWithDecay(queryText, items, k);
    return results.map(r => ({
      key:    r.key,
      value:  r.value,
      score:  r.score,
      cosine: r.cosine,
      decay:  r.decay,
    }));
  },

  /**
   * Reforça a relevância de um fato — atualiza updated_at sem mudar o valor.
   * Chame quando o usuário mencionar explicitamente um fato salvo.
   */
  reinforce(key) {
    const k = key.toLowerCase().trim();
    run("UPDATE facts SET updated_at = strftime('%s','now') WHERE key = ?", [k]);
  },
};

// ─── HISTORY ─────────────────────────────────────────────────────────────────

export const history = {
  add(sessionId, role, content) {
    run('INSERT INTO history (session_id, role, content) VALUES (?, ?, ?)', [sessionId, role, String(content)]);
  },
  getLast(sessionId, n = 20) {
    const rows = query(
      'SELECT role, content FROM history WHERE session_id = ? ORDER BY id DESC LIMIT ?',
      [sessionId, n]
    );
    return rows.reverse();
  },
  getRecent(n = 10) {
    return query('SELECT session_id, role, content, timestamp FROM history ORDER BY id DESC LIMIT ?', [n]).reverse();
  },
  count(sessionId) {
    const rows = query('SELECT COUNT(*) AS n FROM history WHERE session_id = ?', [sessionId]);
    return Number(rows[0]?.n || 0);
  },
  clear(sessionId) {
    run('DELETE FROM history WHERE session_id = ?', [sessionId]);
  },
};

// ─── EPISODES (memória episódica: o que aconteceu, por significado + tempo) ─────

export const episodes = {
  /** Registra um episódio e calcula o embedding local. async. Retorna o id. */
  async add({ summary, sessionId = null, projectId = null, kind = 'turn' } = {}) {
    const text = String(summary || '').trim();
    if (!text) return null;

    let embJson = null;
    try {
      const vec = await embed(text.slice(0, 512));
      embJson = JSON.stringify(vec);
    } catch (err) {
      // Sem embedding o episódio ainda é salvo (buscável por texto)
      console.warn(`  [episodes] embedding falhou: ${err.message?.slice(0, 60)}`);
    }

    // Lê o rowid ANTES de persistir — persist() faz db.export() e zera last_insert_rowid()
    db.run('INSERT INTO episodes (session_id, project_id, kind, summary, embedding) VALUES (?, ?, ?, ?, ?)',
      [sessionId, projectId, kind, text, embJson]);
    const id = Number(query('SELECT last_insert_rowid() AS id')[0]?.id || 0);
    persist();
    return id;
  },

  /** Últimos N episódios por tempo (todos, ou de uma sessão). */
  recent(n = 10, sessionId = null) {
    if (sessionId) {
      return query('SELECT id, kind, summary, timestamp FROM episodes WHERE session_id = ? ORDER BY id DESC LIMIT ?',
        [sessionId, n]).reverse();
    }
    return query('SELECT id, kind, summary, timestamp FROM episodes ORDER BY id DESC LIMIT ?', [n]).reverse();
  },

  /**
   * Busca episódica: significado (embedding) × recência (decaimento), reusando
   * topKWithDecay. Sem embeddings, cai pra busca textual crua (LIKE — sem FTS5 ainda).
   */
  async semanticSearch(queryText, k = 5) {
    const rows = query('SELECT id, kind, summary, timestamp, embedding FROM episodes WHERE embedding IS NOT NULL');
    if (rows.length === 0) {
      return query('SELECT id, kind, summary, timestamp FROM episodes WHERE summary LIKE ? ORDER BY id DESC LIMIT ?',
        [`%${queryText}%`, k]);
    }

    const items = rows.map(r => ({
      id:         r.id,
      kind:       r.kind,
      summary:    r.summary,
      updated_at: r.timestamp,          // topKWithDecay usa updated_at (UNIX seconds)
      embedding:  JSON.parse(r.embedding),
    }));

    const results = await topKWithDecay(queryText, items, k);
    return results.map(r => ({
      id: r.id, kind: r.kind, summary: r.summary,
      timestamp: r.updated_at, score: r.score, cosine: r.cosine, decay: r.decay,
    }));
  },

  count() {
    const rows = query('SELECT COUNT(*) AS n FROM episodes');
    return Number(rows[0]?.n || 0);
  },

  delete(id) {
    run('DELETE FROM episodes WHERE id = ?', [id]);
  },

  /** Remove todos os episódios de um tipo (manutenção/limpeza). */
  purgeKind(kind) {
    run('DELETE FROM episodes WHERE kind = ?', [kind]);
  },
};

// ─── SESSIONS ────────────────────────────────────────────────────────────────

export const sessions = {
  set(sessionId, key, value) {
    const existing = query('SELECT id FROM sessions WHERE session_id = ? AND key = ?', [sessionId, key]);
    const v = JSON.stringify(value);
    if (existing.length > 0) {
      run('UPDATE sessions SET value = ?, timestamp = strftime(\'%s\',\'now\') WHERE session_id = ? AND key = ?', [v, sessionId, key]);
    } else {
      run('INSERT INTO sessions (session_id, key, value) VALUES (?, ?, ?)', [sessionId, key, v]);
    }
  },
  get(sessionId, key) {
    const rows = query('SELECT value FROM sessions WHERE session_id = ? AND key = ?', [sessionId, key]);
    if (!rows[0]) return null;
    try { return JSON.parse(rows[0].value); } catch { return rows[0].value; }
  },
  clear(sessionId) {
    run('DELETE FROM sessions WHERE session_id = ?', [sessionId]);
  },
};

// ─── USER SETTINGS ───────────────────────────────────────────────────────────

const SETTINGS_DEFAULTS = {
  voice:      'faber',
  theme:      'cyberpunk',
  ttsEnabled: 'true',
  micDevice:  '-1',
};

export const settings = {
  get(key) {
    const rows = query('SELECT value FROM user_settings WHERE key = ?', [key]);
    return rows[0]?.value ?? SETTINGS_DEFAULTS[key] ?? null;
  },
  set(key, value) {
    const existing = query('SELECT key FROM user_settings WHERE key = ?', [key]);
    if (existing.length > 0) {
      run('UPDATE user_settings SET value = ?, updated_at = strftime(\'%s\',\'now\') WHERE key = ?', [String(value), key]);
    } else {
      run('INSERT INTO user_settings (key, value) VALUES (?, ?)', [key, String(value)]);
    }
  },
  getAll() {
    const rows = query('SELECT key, value FROM user_settings');
    const result = { ...SETTINGS_DEFAULTS };
    rows.forEach(r => { result[r.key] = r.value; });
    return result;
  },
  setMany(obj) {
    for (const [key, value] of Object.entries(obj)) {
      this.set(key, value);
    }
  },
};

// ─── API unificada ────────────────────────────────────────────────────────────

export const memory = {
  save: (key, value) => facts.set(key, value),
  get: (key) => facts.get(key),
  search: (q) => facts.search(q),
  list: () => facts.list(),
  delete: (key) => facts.delete(key),
  addMessage: (sid, role, content) => history.add(sid, role, content),
  getHistory: (sid, n) => history.getLast(sid, n),
  getRecentHistory: (n) => history.getRecent(n),
  clearHistory: (sid) => history.clear(sid),
  setSession: (sid, key, val) => sessions.set(sid, key, val),
  getSession: (sid, key) => sessions.get(sid, key),
  clearSession: (sid) => sessions.clear(sid),
};

export default memory;

// ─── PROJETOS ────────────────────────────────────────────────────────────────

export const projects = {
  /** Lista todos os projetos */
  list() {
    return query('SELECT * FROM projects ORDER BY active DESC, updated_at DESC');
  },

  /** Projeto ativo no momento */
  getActive() {
    const rows = query('SELECT * FROM projects WHERE active = 1 LIMIT 1');
    return rows[0] || null;
  },

  /** Cria ou obtém projeto por nome */
  upsert(name, description = '') {
    const existing = query('SELECT id FROM projects WHERE name = ?', [name]);
    if (existing.length > 0) {
      run("UPDATE projects SET description = ?, updated_at = strftime('%s','now') WHERE name = ?",
        [description, name]);
      return Number(existing[0].id);
    }
    // Lê o rowid ANTES de persistir — persist() faz db.export() e zera last_insert_rowid()
    db.run('INSERT INTO projects (name, description) VALUES (?, ?)', [name, description]);
    const id = Number(query('SELECT last_insert_rowid() AS id')[0]?.id || 0);
    persist();
    return id;
  },

  /** Ativa um projeto (desativa os outros) */
  activate(nameOrId) {
    run('UPDATE projects SET active = 0');
    if (typeof nameOrId === 'number') {
      run("UPDATE projects SET active = 1, updated_at = strftime('%s','now') WHERE id = ?", [nameOrId]);
    } else {
      run("UPDATE projects SET active = 1, updated_at = strftime('%s','now') WHERE name = ?", [nameOrId]);
    }
    return this.getActive();
  },

  /** Desativa projeto ativo (volta ao contexto global) */
  deactivate() {
    run('UPDATE projects SET active = 0');
  },

  /** Salva fato associado ao projeto */
  setFact(projectId, key, value) {
    const k = key.toLowerCase().trim();
    const existing = query('SELECT id FROM project_facts WHERE project_id = ? AND key = ?', [projectId, k]);
    if (existing.length > 0) {
      run("UPDATE project_facts SET value = ?, updated_at = strftime('%s','now') WHERE project_id = ? AND key = ?",
        [String(value), projectId, k]);
    } else {
      run('INSERT INTO project_facts (project_id, key, value) VALUES (?, ?, ?)', [projectId, k, String(value)]);
    }
  },

  /** Lista fatos de um projeto */
  getFacts(projectId) {
    return query('SELECT key, value FROM project_facts WHERE project_id = ? ORDER BY updated_at DESC', [projectId]);
  },

  /** Deleta projeto e seus fatos */
  delete(name) {
    const rows = query('SELECT id FROM projects WHERE name = ?', [name]);
    if (!rows[0]) return false;
    const id = rows[0].id;
    run('DELETE FROM project_facts WHERE project_id = ?', [id]);
    run('DELETE FROM projects WHERE id = ?', [id]);
    return true;
  },
};

// ─── SESSION META (título automático + projeto) ───────────────────────────────

export const sessionMeta = {
  get(sessionId) {
    const rows = query('SELECT * FROM session_meta WHERE session_id = ?', [sessionId]);
    return rows[0] || null;
  },

  setTitle(sessionId, title) {
    const existing = query('SELECT session_id FROM session_meta WHERE session_id = ?', [sessionId]);
    if (existing.length > 0) {
      run("UPDATE session_meta SET title = ?, updated_at = strftime('%s','now') WHERE session_id = ?",
        [title, sessionId]);
    } else {
      run('INSERT INTO session_meta (session_id, title) VALUES (?, ?)', [sessionId, title]);
    }
  },

  setProject(sessionId, projectId) {
    const existing = query('SELECT session_id FROM session_meta WHERE session_id = ?', [sessionId]);
    if (existing.length > 0) {
      run("UPDATE session_meta SET project_id = ?, updated_at = strftime('%s','now') WHERE session_id = ?",
        [projectId, sessionId]);
    } else {
      run('INSERT INTO session_meta (session_id, project_id) VALUES (?, ?)', [sessionId, projectId]);
    }
  },

  /** Lista sessões recentes com título e projeto */
  listRecent(limit = 20) {
    return query(`
      SELECT sm.session_id, sm.title, sm.created_at, sm.updated_at,
             p.name as project_name
      FROM session_meta sm
      LEFT JOIN projects p ON p.id = sm.project_id
      ORDER BY sm.updated_at DESC LIMIT ?
    `, [limit]);
  },
};

// ─── SCHEDULES (agendamentos e lembretes) ─────────────────────────────────────

export const schedules = {
  /** Adiciona um agendamento. run_at = Unix ms; cron = expressão cron (opcional) */
  add({ label, runAt, cron, repeat = false, actionType = 'notify', payload }) {
    // Lê o rowid ANTES de persistir — persist() faz db.export() e zera last_insert_rowid()
    db.run(`INSERT INTO schedules (label, cron, run_at, repeat, action_type, payload, enabled)
         VALUES (?, ?, ?, ?, ?, ?, 1)`,
      [label, cron || null, runAt || null, repeat ? 1 : 0, actionType, JSON.stringify(payload)]);
    const id = Number(query('SELECT last_insert_rowid() AS id')[0]?.id || 0);
    persist();
    return id;
  },

  /** Lista agendamentos ativos */
  listEnabled() {
    return query('SELECT * FROM schedules WHERE enabled = 1 ORDER BY run_at ASC');
  },

  /** Agendamentos que devem disparar agora (run_at <= now e last_run IS NULL ou repeat=1) */
  getDue() {
    const now = Date.now();
    return query(`
      SELECT * FROM schedules
      WHERE enabled = 1
        AND run_at IS NOT NULL
        AND run_at <= ?
        AND (last_run IS NULL OR (repeat = 1 AND last_run < run_at))
    `, [now]);
  },

  /** Marca como executado; se não repetível, desativa */
  markRan(id, repeat) {
    const now = Date.now();
    if (repeat) {
      run('UPDATE schedules SET last_run = ? WHERE id = ?', [now, id]);
    } else {
      run('UPDATE schedules SET last_run = ?, enabled = 0 WHERE id = ?', [now, id]);
    }
  },

  /** Cancela (desativa) um agendamento por id ou label */
  cancel(idOrLabel) {
    if (typeof idOrLabel === 'number') {
      run('UPDATE schedules SET enabled = 0 WHERE id = ?', [idOrLabel]);
    } else {
      run("UPDATE schedules SET enabled = 0 WHERE label LIKE ?", [`%${idOrLabel}%`]);
    }
  },

  list() {
    return query('SELECT id, label, cron, run_at, repeat, action_type, enabled, last_run FROM schedules ORDER BY run_at ASC');
  },
};
