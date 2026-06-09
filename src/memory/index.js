/**
 * Kernel Palace — Sistema de Memória Persistente
 * 3 camadas: Facts, History, Sessions
 * Banco SQLite via sql.js (WebAssembly — sem compilação nativa)
 */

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
  `);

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
};

// ─── USER SETTINGS ───────────────────────────────────────────────────────────

const SETTINGS_DEFAULTS = {
  voice:      'jarvis',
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
  setSession: (sid, key, val) => sessions.set(sid, key, val),
  getSession: (sid, key) => sessions.get(sid, key),
};

export default memory;
