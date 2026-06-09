/**
 * Embeddings locais via @xenova/transformers (ONNX/WASM — sem API, sem internet)
 *
 * Modelo: Xenova/all-MiniLM-L6-v2
 *   - 25MB, baixado uma única vez em ~/.cache/huggingface
 *   - Multilingual, funciona bem com PT-BR
 *   - 384 dimensões, ~10ms por texto após warm-up
 */

import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));

let _pipeline = null;
let _loading  = false;
let _waiters  = [];

const MODEL = 'Xenova/all-MiniLM-L6-v2';

/** Carrega o pipeline de embeddings uma única vez (lazy + singleton) */
async function getPipeline() {
  if (_pipeline) return _pipeline;

  if (_loading) {
    // Aguarda o carregamento em andamento
    return new Promise((res, rej) => _waiters.push({ res, rej }));
  }

  _loading = true;
  try {
    const { pipeline, env } = await import('@xenova/transformers');

    // Usa cache local para não baixar toda vez
    env.cacheDir = join(__dirname, '..', '..', 'data', 'models');
    env.allowLocalModels = true;

    console.log('  [embeddings] carregando modelo local...');
    _pipeline = await pipeline('feature-extraction', MODEL, {
      quantized: true, // modelo quantizado (menor, mais rápido)
    });
    console.log('  [embeddings] modelo pronto ✓');

    _waiters.forEach(w => w.res(_pipeline));
    return _pipeline;
  } catch (err) {
    _waiters.forEach(w => w.rej(err));
    throw err;
  } finally {
    _loading = false;
    _waiters = [];
  }
}

/**
 * Gera embedding para um texto.
 * Retorna Float32Array de 384 dimensões.
 */
export async function embed(text) {
  const extractor = await getPipeline();
  const output = await extractor(text, { pooling: 'mean', normalize: true });
  return Array.from(output.data); // Array de numbers para facilitar JSON
}

/**
 * Similaridade de cosseno entre dois vetores.
 * Retorna valor entre -1 (oposto) e 1 (idêntico).
 */
export function cosineSim(a, b) {
  if (!a || !b || a.length !== b.length) return 0;
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na  += a[i] * a[i];
    nb  += b[i] * b[i];
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return denom === 0 ? 0 : dot / denom;
}

/**
 * Retorna os top-k itens mais similares ao query.
 * @param {string} query - texto da busca
 * @param {Array<{key, value, embedding}>} items - itens com embeddings pré-calculados
 * @param {number} k - quantos retornar
 */
export async function topK(query, items, k = 5) {
  if (!items || items.length === 0) return [];

  const queryVec = await embed(query);

  return items
    .map(item => ({
      ...item,
      score: cosineSim(queryVec, item.embedding),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}

/**
 * Retorna top-k com decaimento temporal exponencial.
 * Fatos recentes têm peso maior; fatos antigos sem reforço perdem relevância.
 *
 * Fórmula: score_final = cosine_score * e^(-λ * dias_desde_update)
 * λ = 0.018 → meia-vida de ~38 dias (fato com 38 dias vale 50% de um fato de hoje)
 *
 * @param {string} query
 * @param {Array<{key, value, embedding, updated_at}>} items - updated_at em UNIX seconds
 * @param {number} k
 */
export async function topKWithDecay(query, items, k = 5) {
  if (!items || items.length === 0) return [];

  const LAMBDA    = 0.018;
  const now_days  = Date.now() / 1000 / 86400; // dias desde epoch
  const queryVec  = await embed(query);

  return items
    .map(item => {
      const cosine    = cosineSim(queryVec, item.embedding);
      const item_days = item.updated_at ? Number(item.updated_at) / 86400 : now_days;
      const age_days  = Math.max(0, now_days - item_days);
      const decay     = Math.exp(-LAMBDA * age_days);
      return { ...item, score: cosine * decay, cosine, decay };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}
