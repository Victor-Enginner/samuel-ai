/**
 * Tool: memoria_palace — Memoria Cognitiva Temporal com Decaimento (Palace Pattern).
 * Inspirado em Graphiti (knowledge-graph temporal) + Letta/MemGPT (paginacao).
 * - applyTemporalDecay(fact): meia-vida por categoria (180d prefs, 90d temporal, ~perpétuo estático).
 * - shouldPromoteToFact(turn): regras p/ promover conversa -> fato duradouro.
 * - Integracao SQLite samuel.db (tabela facts + facts_meta). Funciona mesmo sem DB (modo puro).
 */
const HALF_LIFE_DAYS = { preferencia: 180, temporal: 90, estatico: 36500, default: 120 };
const LAMBDA = {};
for (const [k, h] of Object.entries(HALF_LIFE_DAYS)) LAMBDA[k] = Math.LN2 / h;
export function halfLifeDays(categoria) { return HALF_LIFE_DAYS[categoria] || HALF_LIFE_DAYS.default; }
export function lambdaFor(categoria) { return LAMBDA[categoria] || LAMBDA.default; }
/** Peso 0..1 de um fato dada a idade em dias. Formula: e^(-λ·dias). */
export function applyTemporalDecay(fact = {}) {
  const cat = fact.categoria || fact.category || 'default';
  const lam = lambdaFor(cat);
  let ageDays = Number(fact.ageDays !== undefined ? fact.ageDays : fact.idadeDias);
  if (!Number.isFinite(ageDays)) {
    const ts = fact.updated_at || fact.updatedAt || fact.created_at || fact.timestamp;
    if (ts) {
      const sec = Number(ts) > 1e12 ? Number(ts) / 1000 : Number(ts);
      const nowS = Date.now() / 1000;
      ageDays = Math.max(0, (nowS - sec) / 86400);
    } else ageDays = 0;
  }
  ageDays = Math.max(0, ageDays);
  const weight = Math.exp(-lam * ageDays);
  return { weight, decay: weight, ageDays, halfLifeDays: halfLifeDays(cat), categoria: cat, expired: weight < 0.05 };
}
/** Decide se um turno de conversa vira fato. Retorna { promote, reason, categoria, key, value, confianca }. */
export function shouldPromoteToFact(turn = {}) {
  const text = String(turn.user || turn.content || turn.text || '').trim();
  const low = text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  if (!text || text.length < 12) return { promote: false, reason: 'curto_demais' };
  if (/^(oi|ola|bom dia|boa tarde|boa noite|obrigado|valeu|tchau|ok|sim|nao)\b/.test(low) && text.length < 40) {
    return { promote: false, reason: 'saudacao_ou_confirmacao' };
  }
  if (/^(abre|fecha|pesquisa|busca|toca|aumenta|diminui|liga|desliga)\b/.test(low)) {
    return { promote: false, reason: 'comando_transitorio' };
  }
  const stat = text.match(/(?:lembre-se|salva|guarda|nunca esque|fato:)/i);
  if (stat) {
    return { promote: true, reason: 'ordem_explicita_memorizar', categoria: 'estatico', key: normKey(text), value: text.slice(0, 500), confianca: 0.95 };
  }
  const pref = text.match(/(?:meu nome e|me chamo|prefiro|gosto de|nao gosto de|odeio|adoro|minha .*? e |sou .*?(programador|engenheiro|medico|professor|estudante)|aniversario.*?(\d{1,2}\/\d{1,2})|moro em|trabalho com|uso linux|uso windows)/i);
  if (pref) {
    return { promote: true, reason: 'preferencia_ou_identidade', categoria: 'preferencia', key: normKey(text), value: text.slice(0, 500), confianca: 0.85 };
  }
  const tmp = text.match(/(?:reuniao|consulta|viagem|voo|prova|entrega|prazo|amanha|semana que vem|dia \d|compromisso|agend)/i);
  if (tmp) {
    return { promote: true, reason: 'fato_temporal', categoria: 'temporal', key: normKey(text), value: text.slice(0, 500), confianca: 0.7 };
  }
  if (text.length > 120 && /(sempre|nunca|todo dia|toda semana|meu|minha)/i.test(text)) {
    return { promote: true, reason: 'duradouro_implicito', categoria: 'preferencia', key: normKey(text), value: text.slice(0, 500), confianca: 0.6 };
  }
  return { promote: false, reason: 'sem_sinal_duradouro' };
}
/** Integracao SQLite opcional — nao quebra sem DB. */
async function withMemory(fn) {
  try {
    const mem = await import('../../memory/index.js');
    if (!mem.getDb || !mem.getDb()) return { skipped: true };
    return { skipped: false, mem, out: await fn(mem) };
  } catch { return { skipped: true }; }
}
export async function reinforceFact(key) {
  const r = await withMemory(async (mem) => { mem.facts.reinforce(key); return { reinforced: key }; });
  return r.skipped ? { reinforced: key, persistido: false } : Object.assign({ persistido: true }, r.out);
}
export async function promoteTurn(turn = {}) {
  const d = shouldPromoteToFact(turn);
  if (!d.promote) return d;
  const r = await withMemory(async (mem) => {
    try { await mem.facts.setWithEmbedding(d.key, '[' + d.categoria + '] ' + d.value); }
    catch { mem.facts.set(d.key, '[' + d.categoria + '] ' + d.value); }
    return { salvo: true };
  });
  return Object.assign({}, d, r.skipped ? { persistido: false } : { persistido: true });
}
export async function searchWithDecay(queryText, k = 6) {
  const r = await withMemory(async (mem) => {
    const rows = await mem.facts.semanticSearch(queryText, k * 2);
    return rows.map((row) => {
      const v = String(row.value || '');
      const m = v.match(/^\[(preferencia|temporal|estatico)\]\s*/);
      const dec = applyTemporalDecay({ categoria: m ? m[1] : 'default', updated_at: row.updated_at });
      return Object.assign({}, row, { categoriaDetectada: m ? m[1] : 'default', decayPalace: dec.weight, scorePalace: (row.score || 0) * dec.weight });
    }).sort((a, b) => b.scorePalace - a.scorePalace).slice(0, k);
  });
  return r.skipped ? [] : r.out;
}
export async function runMemoriaPalace({ action = 'decay_info', fact, turn, query, key } = {}) {
  if (action === 'decay_info') {
    const r = applyTemporalDecay(fact || {});
    return { success: true, action, ...r, message: 'Peso de memoria: ' + (r.weight * 100).toFixed(1) + '% (idade ' + r.ageDays.toFixed(1) + ' dias, meia-vida ' + r.halfLifeDays + ' dias).' };
  }
  if (action === 'avaliar_turno') {
    const d = shouldPromoteToFact(turn || {});
    return { success: true, action, ...d, message: d.promote ? 'Promover para fato (' + d.categoria + '): ' + d.value : 'Nao promover: ' + d.reason + '.' };
  }
  if (action === 'promover_turno') return Object.assign({ success: true, action }, await promoteTurn(turn || {}));
  if (action === 'reforcar') return Object.assign({ success: true, action }, await reinforceFact(key));
  if (action === 'buscar') {
    const rows = await searchWithDecay(query || '', 6);
    return { success: true, action, total: rows.length, resultados: rows, message: rows.length + ' lembranca(s) relevante(s).' };
  }
  return { success: false, action, error: 'Acao invalida.' };
}
export default {
  name: 'memoria_palace',
  description: 'Memoria cognitiva temporal (Palace): decaimento por meia-vida, promocao conversa->fato e busca com decay.',
  parameters: {
    type: 'object',
    properties: {
      action: { type: 'string', enum: ['decay_info', 'avaliar_turno', 'promover_turno', 'reforcar', 'buscar'] },
      fact: { type: 'object' }, turn: { type: 'object' }, query: { type: 'string' }, key: { type: 'string' },
    },
    required: ['action'],
  },
  async execute(args) { return await runMemoriaPalace(args || {}); },
};
function normKey(text) {
  const low = String(text).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, '').trim().split(/\s+/).slice(0, 6).join('_');
  return low.slice(0, 60) || 'fato';
}
/** Varre fatos expirados (peso < 0.05). Retorna lista p/ pruning. */
export function findExpiredFacts(facts = [], nowMs = Date.now()) {
  return facts.map((f) => {
    let ageDays = 0;
    const ts = f.updated_at || f.updatedAt;
    if (ts) { const s = Number(ts) > 1e12 ? Number(ts) / 1000 : Number(ts); ageDays = Math.max(0, (nowMs / 1000 - s) / 86400); }
    else if (Number.isFinite(Number(f.ageDays))) ageDays = Number(f.ageDays);
    const r = applyTemporalDecay({ categoria: f.categoria || f.category || 'default', ageDays });
    return Object.assign({}, f, { ageDays, weight: r.weight });
  }).filter((f) => f.weight < 0.05);
}
