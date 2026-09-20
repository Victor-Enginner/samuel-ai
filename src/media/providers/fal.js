/**
 * fal.ai — provider de mídia por fila REST (https://fal.ai/docs/model-apis/model-endpoints/queue).
 *   POST   https://queue.fal.run/{model}                         → { request_id, status_url, response_url }
 *   GET    .../requests/{id}/status                              → IN_QUEUE | IN_PROGRESS | COMPLETED
 *   GET    .../requests/{id}                                     → saída do modelo (vídeo: { video: { url } })
 * Auth: `Authorization: Key $FAL_KEY` (a chave vem do .env; este código nunca a imprime nem a grava).
 *
 * ENV: FAL_KEY, FAL_QUEUE_URL (padrão https://queue.fal.run — sobrescrevível p/ testes com servidor simulado)
 */
export class FalError extends Error {
  constructor(message, { status = 0, code = 'fal_error' } = {}) {
    super(message);
    this.name = 'FalError';
    this.status = status;
    this.code = code;
  }
}

const base = (env) => String(env.FAL_QUEUE_URL || 'https://queue.fal.run').replace(/\/+$/, '');
const key = (env) => String(env.FAL_KEY || env.FAL_API_KEY || '').trim();
export const falConfigured = (env = process.env) => Boolean(key(env));

const MODEL_RE = /^[a-z0-9][a-z0-9._-]*(\/[a-z0-9][a-z0-9._-]*)+$/i;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function call(url, { method = 'GET', body, env, fetchImpl = fetch, timeoutMs = 30_000 }) {
  const k = key(env);
  if (!k) throw new FalError('FAL_KEY não configurada (crie a chave em fal.ai e coloque no .env você mesmo)', { code: 'fal_no_key' });
  const res = await fetchImpl(url, {
    method,
    headers: { Authorization: `Key ${k}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text();
  let json = {};
  try { json = text ? JSON.parse(text) : {}; } catch { /* corpo não-JSON */ }
  if (!res.ok) {
    const detail = json.detail?.[0]?.msg || json.detail || json.error || json.message || text.slice(0, 200);
    throw new FalError(`fal.ai respondeu ${res.status}: ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 200)}`, { status: res.status, code: res.status === 401 || res.status === 403 ? 'fal_auth' : 'fal_http' });
  }
  return json;
}

/**
 * Envia, espera e devolve a saída. `input` é o corpo do modelo (prompt etc.).
 * @returns {{ requestId, output, videoUrl }}
 */
export async function runFal({ model, input, env = process.env, fetchImpl = fetch, pollMs = 4000, timeoutMs = 10 * 60_000, onProgress = () => {} }) {
  if (!MODEL_RE.test(String(model || ''))) throw new FalError(`id de modelo inválido: "${model}"`, { code: 'fal_bad_model' });
  const b = base(env);
  const sub = await call(`${b}/${model}`, { method: 'POST', body: input, env, fetchImpl });
  const requestId = sub.request_id;
  if (!requestId) throw new FalError('fal.ai não devolveu request_id');
  const statusUrl = sub.status_url || `${b}/${model}/requests/${requestId}/status`;
  const responseUrl = sub.response_url || `${b}/${model}/requests/${requestId}`;
  onProgress({ etapa: 'enfileirado', requestId });

  const limite = Date.now() + timeoutMs;
  for (;;) {
    const st = await call(statusUrl, { env, fetchImpl });
    if (st.status === 'COMPLETED') break;
    if (['FAILED', 'ERROR', 'CANCELLED'].includes(String(st.status).toUpperCase())) throw new FalError(`geração falhou (${st.status})`, { code: 'fal_failed' });
    onProgress({ etapa: String(st.status || '').toLowerCase(), posicao_na_fila: st.queue_position, requestId });
    if (Date.now() > limite) throw new FalError(`tempo esgotado (${Math.round(timeoutMs / 1000)}s); a requisição ${requestId} pode continuar no fal.ai`, { code: 'fal_timeout' });
    await sleep(pollMs);
  }
  const output = await call(responseUrl, { env, fetchImpl });
  const videoUrl = output?.video?.url || output?.videos?.[0]?.url || output?.output?.video?.url || null;
  return { requestId, output, videoUrl };
}
