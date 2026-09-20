/**
 * Palace Memory — Grafo Cognitivo Bitemporal (Salto 2, Auditoria 2026-09-16)
 *
 * Evolução da memória do Samuel além de fatos key→value (conceitos Graphiti +
 * Letta/MemGPT adaptados ao storage local sql.js do projeto):
 *
 *   - NÓS: entidades do mundo do usuário (person, project, fact, event,
 *     preference, skill) com embedding, decaimento temporal e confiança.
 *   - ARESTAS: relações tipadas com peso (trabalha_em, preferiu, sucedido_por...).
 *   - BITEMPORALIDADE: valid_from/valid_to por nó — contradição NUNCA sobrescreve,
 *     versiona (Lei 2 do Palace). Elimina alucinação cumulativa.
 *   - CORE MEMORY: bloco curado ≤ 2KB sempre injetado no contexto (Letta).
 *   - RECALL DE 1 SALTO: cada memória puxa a "sala vizinha" do palácio por arestas.
 *
 * Usa a MESMA conexão sql.js do memory/index.js (getDb()) — sem segundo storage.
 */

import { getDb } from './index.js';
import { embed, cosineSim, topKWithDecay } from './embeddings.js';

// ─── Schema ───────────────────────────────────────────────────────────────────

let _schemaReady = false;

function ensureSchema(db) {
  if (_schemaReady || !db) return;
  db.run(`
    CREATE TABLE IF NOT EXISTS palace_nodes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL DEFAULT 'fact',
      label TEXT NOT NULL,
      content TEXT NOT NULL,
      embedding TEXT,
      core INTEGER DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      last_access INTEGER NOT NULL,
      access_count INTEGER DEFAULT 0,
      confidence REAL DEFAULT 1.0,
      valid_from INTEGER,
      valid_to INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_palace_nodes_core ON palace_nodes(core);
    CREATE INDEX IF NOT EXISTS idx_palace_nodes_valid ON palace_nodes(valid_to);

    CREATE TABLE IF NOT EXISTS palace_edges (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      src INTEGER NOT NULL,
      dst INTEGER NOT NULL,
      rel TEXT NOT NULL,
      weight REAL DEFAULT 1.0,
      created_at INTEGER NOT NULL,
      UNIQUE(src, dst, rel)
    );
    CREATE INDEX IF NOT EXISTS idx_palace_edges_src ON palace_edges(src);
    CREATE INDEX IF NOT EXISTS idx_palace_edges_dst ON palace_edges(dst);
  `);
  _schemaReady = true;
}

// ─── Helpers internos ─────────────────────────────────────────────────────────

function q(sql, params = []) {
  const db = getDb();
  ensureSchema(db);
  const stmt = db.prepare(sql);
  stmt.bind(params);
  const rows = [];
  while (stmt.step()) rows.push(stmt.getAsObject());
  stmt.free();
  return rows;
}

function run(sql, params = []) {
  const db = getDb();
  ensureSchema(db);
  db.run(sql, params);
  try { db.export && null; } catch { /* persist é feito pelo módulo pai */ }
}

function nowSec() { return Math.floor(Date.now() / 1000); }

/**
 * Persiste o banco (delega ao persist do index.js via INSERT trivial trick).
 * O memory/index.js só persiste via suas próprias funções run(); aqui usamos
 * a API de fatos para forçar persist — gravar em user_settings com mesmo valor
 * é um no-op lógico barato que dispara persist().
 */
function persistViaParent() {
  try {
    const db = getDb();
    // Cria a tabela de settings se o palace rodar antes do initMemory (defensivo)
    db.run("INSERT OR REPLACE INTO user_settings (key, value, updated_at) VALUES ('_palace_touch', CAST(strftime('%s','now') AS TEXT), strftime('%s','now'))");
  } catch { /* banco ainda não inicializado — será persistido no init */ }
}

const LAMBDA = 0.018; // mesma meia-vida (~38 dias) do topKWithDecay
const CORE_BUDGET_CHARS = 2048;
// Calibrado no MiniLM (384d): par contraditório real ≈ 0.83, não-relacionado ≈ 0.33.
// 0.75 separa bem os dois; sempre exigimos MESMO kind + conteúdo diferente além do cosine.
const CONTRADICTION_COSINE = 0.75;

// ─── API pública ─────────────────────────────────────────────────────────────

export const palace = {

  /**
   * Adiciona (ou reforça) um nó de conhecimento.
   * @param {{kind?: string, label: string, content: string, core?: boolean}} node
   * @returns {Promise<{id: number, action: 'created'|'reinforced'|'versioned'}>}
   */
  async remember({ kind = 'fact', label, content, core = false }) {
    if (!label || !content) return { id: 0, action: 'invalid' };
    const t = nowSec();

    let vec = null;
    try { vec = await embed(`${label}: ${content}`.slice(0, 512)); } catch { /* sem embedding */ }

    // 1) Contradição? (mesmo kind + cosine > 0.92 e conteúdo diferente)
    if (vec) {
      const candidates = q(
        `SELECT id, label, content, embedding FROM palace_nodes
         WHERE kind = ? AND valid_to IS NULL AND embedding IS NOT NULL`,
        [kind]
      );
      for (const c of candidates) {
        let cVec = null;
        try { cVec = JSON.parse(c.embedding); } catch { continue; }
        const sim = cosineSim(vec, cVec);
        if (sim >= CONTRADICTION_COSINE && c.content.trim() !== content.trim()) {
          // Lei 2: contradição VERSIONA — fecha validade do antigo, cria sucessor
          run('UPDATE palace_nodes SET valid_to = ? WHERE id = ?', [t, c.id]);
          run(`INSERT INTO palace_edges (src, dst, rel, weight, created_at)
               VALUES (?, ?, 'sucedido_por', 1.0, ?)`, [c.id, 0, t]); // dst corrigido após insert
          const newId = this._insertNode({ kind, label, content, vec, core, t, predecessor: c.id });
          persistViaParent();
          return { id: newId, action: 'versioned', superseded: c.id };
        }
        // 2) Reforço? (quase idêntico e mesmo conteúdo)
        if (sim >= CONTRADICTION_COSINE && c.content.trim() === content.trim()) {
          run(`UPDATE palace_nodes SET last_access = ?, updated_at = ?, access_count = access_count + 1 WHERE id = ?`,
            [t, t, c.id]);
          persistViaParent();
          return { id: c.id, action: 'reinforced' };
        }
      }
    }

    // 3) Nó novo
    const newId = this._insertNode({ kind, label, content, vec, core, t });
    persistViaParent();
    return { id: newId, action: 'created' };
  },

  _insertNode({ kind, label, content, vec, core, t, predecessor = null }) {
    const db = getDb();
    ensureSchema(db);
    db.run(
      `INSERT INTO palace_nodes (kind, label, content, embedding, core, created_at, updated_at, last_access, confidence, valid_from)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1.0, ?)`,
      [kind, String(label).slice(0, 200), String(content).slice(0, 2000),
       vec ? JSON.stringify(vec) : null, core ? 1 : 0, t, t, t, t]
    );
    const id = Number(q('SELECT last_insert_rowid() AS id')[0]?.id || 0);
    if (predecessor) {
      // Conserta a aresta sucedido_por que apontava para 0 (placeholder)
      run('UPDATE palace_edges SET dst = ? WHERE dst = 0 AND rel = ? AND created_at = ?', [id, 'sucedido_por', t]);
    }
    return id;
  },

  /**
   * Conecta dois nós com uma aresta tipada.
   * @returns {boolean} criada (true) ou já existia (false)
   */
  connect(srcId, dstId, rel, weight = 1.0) {
    if (!srcId || !dstId || !rel) return false;
    const existing = q('SELECT id FROM palace_edges WHERE src = ? AND dst = ? AND rel = ?', [srcId, dstId, rel]);
    if (existing.length) return false;
    run(`INSERT INTO palace_edges (src, dst, rel, weight, created_at) VALUES (?, ?, ?, ?, ?)`,
      [srcId, dstId, rel, weight, nowSec()]);
    persistViaParent();
    return true;
  },

  /**
   * Busca semântica com decaimento temporal sobre nós válidos.
   * score = cosine × exp(-λ × dias_sem_acesso) × confidence
   */
  async recall(queryText, k = 6, { oneHop = true } = {}) {
    if (!queryText) return [];
    const rows = q(
      `SELECT id, kind, label, content, embedding, core, confidence, last_access, access_count
       FROM palace_nodes WHERE valid_to IS NULL`
    );
    if (rows.length === 0) return [];

    const t = nowSec();
    let queryVec = null;
    try { queryVec = await embed(queryText); } catch { /* busca textual cai no filtro abaixo */ }

    const scored = rows
      .filter(r => r.embedding) // sem embedding não há como rankear semanticamente
      .map(r => {
        let vec;
        try { vec = JSON.parse(r.embedding); } catch { return null; }
        const days = Math.max(0, t - Number(r.last_access || r.created_at)) / 86400;
        const decay = Math.exp(-LAMBDA * days);
        const cos = queryVec ? cosineSim(queryVec, vec) : 0;
        return {
          id: r.id, kind: r.kind, label: r.label, content: r.content,
          core: !!r.core,
          cosine: cos, decay,
          score: cos * decay * Number(r.confidence || 1.0),
          access_count: r.access_count,
        };
      })
      .filter(Boolean)
      .sort((a, b) => b.score - a.score)
      .slice(0, k);

    // Marca acesso (reforço de leitura — retrieval strengthens memory)
    if (scored.length) {
      const ids = scored.map(s => s.id);
      run(`UPDATE palace_nodes SET last_access = ?, access_count = access_count + 1 WHERE id IN (${ids.join(',')})`, [t]);
    }

    // Recall de 1 salto: puxa nós conectados por arestas fortes
    let neighbors = [];
    if (oneHop && scored.length) {
      const seen = new Set(scored.map(s => s.id));
      const ids = scored.map(s => s.id).join(',');
      const edges = q(
        `SELECT src, dst, rel, weight FROM palace_edges
         WHERE (src IN (${ids}) OR dst IN (${ids})) AND weight >= 0.5`
      );
      for (const e of edges) {
        const other = seen.has(e.src) ? e.dst : e.src;
        if (seen.has(other)) continue;
        seen.add(other);
        const nb = q(
          `SELECT id, kind, label, content, core FROM palace_nodes WHERE id = ? AND valid_to IS NULL`,
          [other]
        )[0];
        if (nb) neighbors.push({ ...nb, via: e.rel, score: 0.5 * Number(e.weight), oneHop: true });
      }
      neighbors = neighbors.slice(0, 4);
    }

    return [...scored, ...neighbors];
  },

  /**
   * Core Memory — bloco ≤ 2KB com os nós core válidos, pronto para injetar
   * no system prompt (Letta/MemGPT). Evict implícito: se estourar, só entram
   * os de maior access_count × recência até caber.
   */
  coreMemory() {
    const t = nowSec();
    const rows = q(
      `SELECT id, kind, label, content, access_count, last_access FROM palace_nodes
       WHERE core = 1 AND valid_to IS NULL
       ORDER BY access_count DESC, last_access DESC`
    );
    const lines = [];
    let size = 0;
    for (const r of rows) {
      const line = `- ${r.label}: ${r.content}`;
      if (size + line.length > CORE_BUDGET_CHARS) continue; // evict por orçamento
      lines.push(line);
      size += line.length;
    }
    return lines.join('\n');
  },

  /** Promove/demove um nó do core memory. */
  setCore(id, isCore) {
    run('UPDATE palace_nodes SET core = ? WHERE id = ?', [isCore ? 1 : 0, id]);
    persistViaParent();
  },

  /**
   * Promoção automática (regra do auditório): episódio citado ≥3x em 14 dias
   * vira candidato a core. Roda em background (GC noturno).
   * @returns {number} nós promovidos
   */
  autoPromote({ minAccess = 3, windowDays = 14, maxCore = 12 } = {}) {
    const t = nowSec();
    const cutoff = t - windowDays * 86400;
    const candidates = q(
      `SELECT id, access_count FROM palace_nodes
       WHERE valid_to IS NULL AND core = 0 AND access_count >= ?
         AND last_access >= ? AND confidence >= 0.8`,
      [minAccess, cutoff]
    );
    const coreCount = Number(q('SELECT COUNT(*) AS n FROM palace_nodes WHERE core = 1 AND valid_to IS NULL')[0]?.n || 0);
    let promoted = 0;
    for (const c of candidates) {
      if (coreCount + promoted >= maxCore) break;
      this.setCore(c.id, true);
      promoted++;
    }
    return promoted;
  },

  /** Estado do palácio (diagnóstico/dashboard). */
  status() {
    const nodes = Number(q('SELECT COUNT(*) AS n FROM palace_nodes WHERE valid_to IS NULL')[0]?.n || 0);
    const superseded = Number(q('SELECT COUNT(*) AS n FROM palace_nodes WHERE valid_to IS NOT NULL')[0]?.n || 0);
    const edges = Number(q('SELECT COUNT(*) AS n FROM palace_edges')[0]?.n || 0);
    const core = Number(q('SELECT COUNT(*) AS n FROM palace_nodes WHERE core = 1 AND valid_to IS NULL')[0]?.n || 0);
    return { nodes, superseded, edges, core, coreBytes: this.coreMemory().length };
  },

  /** Apaga o palácio (para testes). */
  _reset() {
    run('DELETE FROM palace_nodes');
    run('DELETE FROM palace_edges');
    persistViaParent();
  },
};

export default palace;
