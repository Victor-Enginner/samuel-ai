/**
 * Cache de Respostas Rápidas
 *
 * Para perguntas simples IDÊNTICAS (mesma mensagem normalizada),
 * retorna a resposta cacheada sem chamar o LLM — latência ~0ms.
 *
 * Regras de segurança:
 *   - Só age quando regexSimple=true (match exato e determinístico do arbiter) —
 *     mensagens classificadas por embedding podem depender de contexto e NÃO
 *     podem receber resposta cacheada
 *   - Lookup por igualdade exata da mensagem normalizada (sem similaridade —
 *     "parecido" não é "igual" quando a resposta depende da conversa)
 *   - Nunca cacheia respostas que usaram tools (efeitos colaterais)
 *   - Nunca cacheia respostas de erro
 *   - TTL padrão: 5 minutos (respostas simples mudam pouco)
 */

import { embed }   from '../memory/embeddings.js';
import { logger }  from '../monitor/logger.js';

// ─── Configuração ─────────────────────────────────────────────────────────────

const DEFAULT_TTL_MS        = 5 * 60 * 1000;   // 5 minutos
const MAX_CACHE_ENTRIES     = 200;              // limite para não crescer infinitamente
const PRUNE_INTERVAL_MS     = 10 * 60 * 1000;  // limpa expirados a cada 10 min

// TTLs por tipo de pergunta — perguntas temporais expiram rápido, identidade nunca
const TTL_BY_PATTERN = [
  { pattern: /^(que|qual) (horas?|hora)/i,             ttl: 60 * 1000 },          // 1 min
  { pattern: /^(qual (é a |a )?data|que dia (é hoje))/i, ttl: 60 * 60 * 1000 },  // 1 hora
  { pattern: /^(quem é você|qual (é o )?seu nome|o que você (é|faz))/i, ttl: 365 * 24 * 60 * 60 * 1000 }, // 1 ano
  { pattern: /^(qual (é a |a )?sua versão|que versão)/i, ttl: 365 * 24 * 60 * 60 * 1000 }, // 1 ano
];

/**
 * Determina o TTL correto baseado no conteúdo da pergunta.
 * Perguntas temporais expiram rápido; perguntas de identidade do bot são permanentes.
 */
function getTTL(messageText) {
  for (const { pattern, ttl } of TTL_BY_PATTERN) {
    if (pattern.test(messageText)) return ttl;
  }
  return DEFAULT_TTL_MS;
}

let _db = null;

export function initCache(db) {
  _db = db;
  // Limpeza periódica de entradas expiradas
  setInterval(pruneExpired, PRUNE_INTERVAL_MS);
}

// ─── Normalização ──────────────────────────────────────────────────────────────

/**
 * Normaliza a mensagem antes de embedar para maximizar taxa de hit.
 * "Qual MEU projeto?" e "qual meu projeto" devem ser considerados iguais.
 */
function normalize(text) {
  return text
    .toLowerCase()
    .trim()
    .replace(/[?!.,;:]+$/, '')   // remove pontuação final
    .replace(/\s+/g, ' ');       // colapsa espaços
}

// ─── Leitura do cache ─────────────────────────────────────────────────────────

/**
 * Verifica se existe resposta cacheada para mensagem normalizada IDÊNTICA.
 * @param {string} messageText
 * @returns {{ hit: true, response: string, cacheId: number }
 *          |{ hit: false }}
 */
export async function checkCache(messageText) {
  if (!_db) return { hit: false };

  const now  = Date.now();
  const norm = normalize(messageText);

  let best = null;
  try {
    const stmt = _db.prepare(
      'SELECT id, response FROM response_cache WHERE message_norm = ? AND expires_at > ? ORDER BY created_at DESC LIMIT 1'
    );
    stmt.bind([norm, now]);
    if (stmt.step()) best = stmt.getAsObject();
    stmt.free();
  } catch {
    return { hit: false };
  }

  if (best) {
    // Incrementa hit_count em background
    setImmediate(() => {
      try {
        _db.run('UPDATE response_cache SET hit_count = hit_count + 1 WHERE id = ?', [best.id]);
      } catch { /* ok */ }
    });

    logger.info('cache', `HIT (exato) "${norm.slice(0, 50)}"`);
    return { hit: true, response: best.response, cacheId: best.id };
  }

  logger.debug('cache', `miss "${norm.slice(0, 50)}"`);
  return { hit: false };
}

// ─── Escrita no cache ─────────────────────────────────────────────────────────

/**
 * Armazena uma nova resposta no cache.
 * Chamado após o pipeline completar com sucesso, sem tools e sem erro.
 *
 * @param {string} messageText
 * @param {string} response
 * @param {number} [ttlMs]
 */
export async function writeCache(messageText, response, ttlMs = null) {
  ttlMs = ttlMs ?? getTTL(messageText);
  if (!_db) return;
  if (!response || response.length < 4) return;

  const norm = normalize(messageText);

  // Não cacheia mensagens muito curtas (pode ser ruído)
  if (norm.length < 4) return;

  try {
    const vec       = await embed(norm);
    const now       = Date.now();
    const expiresAt = now + ttlMs;

    _db.run(
      `INSERT INTO response_cache (message_norm, message_embedding, response, hit_count, created_at, expires_at)
       VALUES (?, ?, ?, 0, ?, ?)`,
      [norm, JSON.stringify(vec), response, now, expiresAt]
    );

    logger.debug('cache', `write "${norm.slice(0, 50)}" TTL=${Math.round(ttlMs / 1000)}s`);

    // Mantém o cache enxuto — remove a entrada mais antiga se ultrapassar o limite
    try {
      const countStmt = _db.prepare('SELECT COUNT(*) as n FROM response_cache');
      countStmt.step();
      const { n } = countStmt.getAsObject();
      countStmt.free();
      if (n > MAX_CACHE_ENTRIES) {
        _db.run('DELETE FROM response_cache WHERE id = (SELECT id FROM response_cache ORDER BY created_at ASC LIMIT 1)');
      }
    } catch { /* ok */ }

  } catch (err) {
    logger.warn('cache', `Falha ao escrever: ${err.message?.slice(0, 60)}`);
  }
}

// ─── Manutenção ───────────────────────────────────────────────────────────────

function pruneExpired() {
  if (!_db) return;
  try {
    _db.run('DELETE FROM response_cache WHERE expires_at <= ?', [Date.now()]);
    logger.debug('cache', 'expirados removidos');
  } catch { /* ok */ }
}

/** Retorna estatísticas do cache para diagnóstico */
export function getCacheStats() {
  if (!_db) return { total: 0, valid: 0, hits: 0 };
  try {
    const now  = Date.now();
    const s1   = _db.prepare('SELECT COUNT(*) as n FROM response_cache');
    s1.step(); const { n: total } = s1.getAsObject(); s1.free();

    const s2   = _db.prepare('SELECT COUNT(*) as n FROM response_cache WHERE expires_at > ?');
    s2.bind([now]); s2.step(); const { n: valid } = s2.getAsObject(); s2.free();

    const s3   = _db.prepare('SELECT COALESCE(SUM(hit_count),0) as h FROM response_cache');
    s3.step(); const { h: hits } = s3.getAsObject(); s3.free();

    return { total: Number(total), valid: Number(valid), hits: Number(hits) };
  } catch { return { total: 0, valid: 0, hits: 0 }; }
}

// ─── Estágio do pipeline ──────────────────────────────────────────────────────

/**
 * Stage 3.5 — responseCache
 * Inserido entre reflex e skillFastPath.
 * Só age quando regexSimple === true (match determinístico do arbiter) —
 * classificação por embedding não basta: a mensagem pode depender do contexto
 * da conversa e a resposta cacheada ignoraria esse contexto.
 */
export async function responseCacheStage(ctx) {
  if (!ctx.isSimple || !ctx.regexSimple) return {};

  const result = await checkCache(ctx.effectiveMessage || ctx.userMessage);

  if (result.hit) {
    return {
      stop:    true,
      response: result.response,
      context: { response: result.response, fromCache: true },
    };
  }

  return {};
}
