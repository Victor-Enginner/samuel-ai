/**
 * FreeLLMAPI Media Provider — geração de imagem e vídeo via FreeLLMAPI.
 *
 * Repo: https://github.com/tashfeenahmed/freellmapi
 * O FreeLLMAPI expõe /v1/images/generations e /v1/videos/generations roteando
 * pelos providers que servem modelos de mídia. O Samuel usa isso como segundo
 * motor de mídia (o primeiro é a Agnes), 100% no mesmo proxy que já agrega os
 * 635+ endpoints de LLM free.
 *
 * ENV:
 *   FREELLMAPI_URL=http://localhost:8000/v1
 *   FREELLMAPI_API_KEY=
 *   FREELLMAPI_IMAGE_MODEL=flux-schnell        (modelo de imagem do catálogo)
 *   FREELLMAPI_VIDEO_MODEL=wan-2.1-t2v         (modelo de vídeo do catálogo)
 *   FREELLMAPI_MEDIA_TIMEOUT_MS=120000
 *   FREELLMAPI_VIDEO_POLL_INTERVAL_MS=5000
 *   FREELLMAPI_VIDEO_POLL_TIMEOUT_MS=600000
 */

export class FreeLLMApiMediaError extends Error {
  constructor(message, { status = 0, code = 'freellmapi_media_error', retryable = false } = {}) {
    super(message);
    this.name = 'FreeLLMApiMediaError';
    this.status = status;
    this.code = code;
    this.retryable = retryable;
  }
}

function baseUrl(env = process.env) {
  const raw = String(env.FREELLMAPI_URL || '').trim().replace(/\/+$/, '');
  if (!raw) return null;
  return /\/v1$/.test(raw) ? raw : `${raw}/v1`;
}

function headers(env = process.env) {
  const apiKey = String(env.FREELLMAPI_API_KEY || '').trim();
  return {
    'Content-Type': 'application/json',
    ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
  };
}

export function isFreeLLMApiMediaConfigured(env = process.env) {
  return Boolean(baseUrl(env));
}

function signalFor(timeoutMs, externalSignal) {
  const t = AbortSignal.timeout(timeoutMs);
  return externalSignal ? AbortSignal.any([externalSignal, t]) : t;
}

function imageUrlFrom(payload) {
  const item = Array.isArray(payload?.data) ? payload.data[0] : null;
  return item?.url || item?.b64_json ? (item.url || `data:image/png;base64,${item.b64_json}`) : null;
}

/**
 * Gera uma imagem. Devolve { imageUrl, provider, prompt }.
 */
export async function generateFreeLLMApiImage({ prompt, size = '1024x1024' }, { env = process.env, signal } = {}) {
  const base = baseUrl(env);
  if (!base) throw new FreeLLMApiMediaError('FreeLLMAPI não configurada (FREELLMAPI_URL).', { code: 'disabled' });
  const cleanPrompt = String(prompt || '').trim();
  if (!cleanPrompt) throw new FreeLLMApiMediaError('Descreva a imagem desejada.', { code: 'invalid_prompt' });

  const model = String(env.FREELLMAPI_IMAGE_MODEL || 'flux-schnell').trim();
  const timeoutMs = Math.max(10_000, Number(env.FREELLMAPI_MEDIA_TIMEOUT_MS) || 120_000);

  let response;
  try {
    response = await fetch(`${base}/images/generations`, {
      method: 'POST',
      headers: headers(env),
      body: JSON.stringify({ model, prompt: cleanPrompt, size, n: 1 }),
      signal: signalFor(timeoutMs, signal),
    });
  } catch (error) {
    const cancelled = signal?.aborted;
    throw new FreeLLMApiMediaError(
      cancelled ? 'Geração cancelada.' : 'Não foi possível conectar à FreeLLMAPI.',
      { code: cancelled ? 'cancelled' : 'connection_error', retryable: !cancelled },
    );
  }

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new FreeLLMApiMediaError(`FreeLLMAPI imagens HTTP ${response.status}: ${detail.slice(0, 200)}`, {
      status: response.status,
      retryable: response.status === 429 || response.status >= 500,
    });
  }

  const payload = await response.json().catch(() => null);
  const imageUrl = imageUrlFrom(payload);
  if (!imageUrl) throw new FreeLLMApiMediaError('FreeLLMAPI não devolveu uma imagem válida.', { code: 'invalid_response' });
  return { imageUrl, provider: 'freellmapi', model, prompt: cleanPrompt, type: 'image', status: 'completed' };
}

/**
 * Cria um vídeo. Normaliza resposta síncrona e assíncrona (job com videoId).
 */
export async function createFreeLLMApiVideo({ prompt, width = 1152, height = 768, seconds }, { env = process.env, signal } = {}) {
  const base = baseUrl(env);
  if (!base) throw new FreeLLMApiMediaError('FreeLLMAPI não configurada (FREELLMAPI_URL).', { code: 'disabled' });
  const cleanPrompt = String(prompt || '').trim();
  if (!cleanPrompt) throw new FreeLLMApiMediaError('Descreva o vídeo desejado.', { code: 'invalid_prompt' });

  const model = String(env.FREELLMAPI_VIDEO_MODEL || 'wan-2.1-t2v').trim();
  const timeoutMs = Math.max(10_000, Number(env.FREELLMAPI_MEDIA_TIMEOUT_MS) || 120_000);
  const body = { model, prompt: cleanPrompt, width, height };
  if (Number.isFinite(Number(seconds)) && Number(seconds) > 0) body.duration = Number(seconds);

  let response;
  try {
    response = await fetch(`${base}/videos/generations`, {
      method: 'POST',
      headers: headers(env),
      body: JSON.stringify(body),
      signal: signalFor(timeoutMs, signal),
    });
  } catch (error) {
    const cancelled = signal?.aborted;
    throw new FreeLLMApiMediaError(
      cancelled ? 'Geração cancelada.' : 'Não foi possível conectar à FreeLLMAPI.',
      { code: cancelled ? 'cancelled' : 'connection_error', retryable: !cancelled },
    );
  }

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new FreeLLMApiMediaError(`FreeLLMAPI vídeos HTTP ${response.status}: ${detail.slice(0, 200)}`, {
      status: response.status,
      retryable: response.status === 429 || response.status >= 500,
    });
  }

  const payload = await response.json().catch(() => null);
  const videoUrl = payload?.url || payload?.data?.[0]?.url || payload?.video_url || null;
  const videoId = payload?.id || payload?.video_id || payload?.job_id || null;
  const status = String(payload?.status || (videoUrl ? 'completed' : (videoId ? 'queued' : 'unknown')));

  return {
    videoUrl,
    videoId,
    status,
    progress: Number(payload?.progress ?? 0) || 0,
    provider: 'freellmapi',
    model,
    prompt: cleanPrompt,
    type: 'video',
  };
}

/** Consulta status de um job de vídeo. */
export async function getFreeLLMApiVideo(videoId, { env = process.env, signal } = {}) {
  const base = baseUrl(env);
  if (!base) throw new FreeLLMApiMediaError('FreeLLMAPI não configurada (FREELLMAPI_URL).', { code: 'disabled' });
  const timeoutMs = Math.max(5_000, Number(env.FREELLMAPI_MEDIA_TIMEOUT_MS) || 120_000);

  const response = await fetch(`${base}/videos/generations/${encodeURIComponent(String(videoId))}`, {
    headers: headers(env),
    signal: signalFor(timeoutMs, signal),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new FreeLLMApiMediaError(`FreeLLMAPI vídeos HTTP ${response.status}: ${detail.slice(0, 200)}`, {
      status: response.status,
      retryable: response.status >= 500,
    });
  }
  const payload = await response.json().catch(() => null);
  const videoUrl = payload?.url || payload?.data?.[0]?.url || payload?.video_url || null;
  return {
    videoId: payload?.id || videoId,
    videoUrl,
    status: String(payload?.status || (videoUrl ? 'completed' : 'unknown')),
    progress: Number(payload?.progress ?? 0) || 0,
    provider: 'freellmapi',
    type: 'video',
  };
}

/** Aguarda a conclusão de um vídeo (polling). */
export async function waitForFreeLLMApiVideo(videoId, { env = process.env, signal } = {}) {
  const intervalMs = Math.max(1_000, Number(env.FREELLMAPI_VIDEO_POLL_INTERVAL_MS) || 5_000);
  const deadlineMs = Math.max(30_000, Number(env.FREELLMAPI_VIDEO_POLL_TIMEOUT_MS) || 600_000);
  const start = Date.now();

  while (Date.now() - start < deadlineMs) {
    if (signal?.aborted) throw new FreeLLMApiMediaError('Espera cancelada.', { code: 'cancelled' });
    const result = await getFreeLLMApiVideo(videoId, { env, signal });
    if (result.status === 'completed' && result.videoUrl) return result;
    if (result.status === 'failed') throw new FreeLLMApiMediaError('A geração do vídeo falhou no provider.', { code: 'failed' });
    await new Promise(resolve => setTimeout(resolve, intervalMs));
  }
  throw new FreeLLMApiMediaError('O vídeo continuou em produção além do tempo limite.', { code: 'timeout' });
}

export default {
  FreeLLMApiMediaError,
  isFreeLLMApiMediaConfigured,
  generateFreeLLMApiImage,
  createFreeLLMApiVideo,
  getFreeLLMApiVideo,
  waitForFreeLLMApiVideo,
};
