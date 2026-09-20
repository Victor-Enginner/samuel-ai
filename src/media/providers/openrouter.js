/**
 * OpenRouter — API de vídeo assíncrona (https://openrouter.ai/docs/guides/overview/multimodal/video-generation).
 *   POST /api/v1/videos                       { model, prompt, duration?, resolution?, aspect_ratio?, generate_audio? }
 *   GET  /api/v1/videos/{jobId}               status: pending | in_progress | completed | failed  (+ unsigned_urls)
 *   GET  /api/v1/videos/{jobId}/content?index=0   MP4 (exige Authorization)
 *   GET  /api/v1/videos/models                modelos, durações/resoluções suportadas e pricing_skus
 * Todos os modelos de VÍDEO são pagos (créditos OpenRouter); os modelos ":free" são só texto.
 * ENV: OPENROUTER_API_KEY, OPENROUTER_BASE_URL (padrão https://openrouter.ai/api/v1 — sobrescrevível p/ testes)
 */
export class OpenRouterVideoError extends Error {
  constructor(message, { status = 0, code = 'openrouter_video_error' } = {}) {
    super(message);
    this.name = 'OpenRouterVideoError';
    this.status = status;
    this.code = code;
  }
}

const base = (env) => String(env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1').replace(/\/+$/, '');
const key = (env) => String(env.OPENROUTER_API_KEY || '').trim();
export const openRouterConfigured = (env = process.env) => Boolean(key(env));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MODEL_RE = /^[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._:-]*$/i;

async function call(path, { method = 'GET', body, env, fetchImpl = fetch, raw = false, timeoutMs = 30_000 }) {
  const k = key(env);
  if (!k) throw new OpenRouterVideoError('OPENROUTER_API_KEY não configurada', { code: 'openrouter_no_key' });
  const res = await fetchImpl(base(env) + path, {
    method,
    headers: { Authorization: `Bearer ${k}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (raw) {
    if (!res.ok) throw new OpenRouterVideoError(`OpenRouter respondeu ${res.status} ao baixar o vídeo`, { status: res.status });
    return res;
  }
  const text = await res.text();
  let json = {};
  try { json = text ? JSON.parse(text) : {}; } catch { /* corpo não-JSON */ }
  if (!res.ok) {
    const detail = json.error?.message || json.message || text.slice(0, 200);
    throw new OpenRouterVideoError(`OpenRouter respondeu ${res.status}: ${detail}`, { status: res.status, code: res.status === 402 ? 'openrouter_no_credits' : res.status === 401 ? 'openrouter_auth' : 'openrouter_http' });
  }
  return json;
}

export async function listVideoModels({ env = process.env, fetchImpl = fetch } = {}) {
  const j = await call('/videos/models', { env, fetchImpl });
  return Array.isArray(j) ? j : j.data || j.models || [];
}

/** Envia, espera e devolve { jobId, urls, baixar(): Response }. */
export async function runOpenRouterVideo({ model, prompt, duration, resolution, aspectRatio, audio = false, env = process.env, fetchImpl = fetch, pollMs = 5000, timeoutMs = 10 * 60_000, onProgress = () => {} }) {
  if (!MODEL_RE.test(String(model || ''))) throw new OpenRouterVideoError(`slug de modelo inválido: "${model}"`, { code: 'openrouter_bad_model' });
  const body = { model, prompt, ...(duration ? { duration } : {}), ...(resolution ? { resolution } : {}), ...(aspectRatio ? { aspect_ratio: aspectRatio } : {}), generate_audio: !!audio };
  const sub = await call('/videos', { method: 'POST', body, env, fetchImpl });
  const jobId = sub.id || sub.job_id || sub.jobId;
  if (!jobId) throw new OpenRouterVideoError('OpenRouter não devolveu o id do job');
  onProgress({ etapa: 'enfileirado', jobId });

  const limite = Date.now() + timeoutMs;
  let st;
  for (;;) {
    st = await call(`/videos/${encodeURIComponent(jobId)}`, { env, fetchImpl });
    if (st.status === 'completed') break;
    if (st.status === 'failed') throw new OpenRouterVideoError(`geração falhou: ${st.error?.message || st.error || 'sem detalhe'}`, { code: 'openrouter_failed' });
    onProgress({ etapa: st.status, jobId });
    if (Date.now() > limite) throw new OpenRouterVideoError(`tempo esgotado (${Math.round(timeoutMs / 1000)}s); o job ${jobId} pode continuar no OpenRouter`, { code: 'openrouter_timeout' });
    await sleep(pollMs);
  }
  return { jobId, urls: st.unsigned_urls || [], baixar: () => call(`/videos/${encodeURIComponent(jobId)}/content?index=0`, { env, fetchImpl, raw: true, timeoutMs: 120_000 }) };
}
