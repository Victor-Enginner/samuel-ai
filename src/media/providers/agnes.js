const DEFAULT_BASE_URL = 'https://apihub.agnes-ai.com';
const DEFAULT_IMAGE_MODEL = 'agnes-image-2.1-flash';
const DEFAULT_VIDEO_MODEL = 'agnes-video-v2.0';
const IMAGE_SIZES = new Set(['1K', '2K', '3K', '4K']);
const IMAGE_RATIOS = new Set(['1:1', '3:4', '4:3', '16:9', '9:16', '2:3', '3:2', '21:9']);
const VIDEO_STATUSES = new Set(['queued', 'in_progress', 'completed', 'failed']);

export class AgnesApiError extends Error {
  constructor(message, { status = 0, code = 'agnes_error', retryable = false } = {}) {
    super(message);
    this.name = 'AgnesApiError';
    this.status = status;
    this.code = code;
    this.retryable = retryable;
  }
}

function booleanEnv(value, fallback = false) {
  if (value === undefined || value === null || value === '') return fallback;
  return String(value).trim().toLowerCase() === 'true';
}

function boundedInteger(value, fallback, min, max) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? Math.min(max, Math.max(min, parsed)) : fallback;
}

function cleanBaseUrl(value) {
  const raw = String(value || DEFAULT_BASE_URL).trim().replace(/\/+$/, '').replace(/\/v1$/i, '');
  let url;
  try { url = new URL(raw); } catch { throw new AgnesApiError('A URL da Agnes configurada é inválida.', { code: 'invalid_config' }); }
  const localHttp = url.protocol === 'http:' && ['localhost', '127.0.0.1', '::1'].includes(url.hostname);
  if (url.protocol !== 'https:' && !localHttp) {
    throw new AgnesApiError('A conexão com a Agnes precisa usar HTTPS.', { code: 'invalid_config' });
  }
  url.pathname = url.pathname.replace(/\/+$/, '');
  url.search = '';
  url.hash = '';
  return url.toString().replace(/\/$/, '');
}

export function getAgnesConfig(env = process.env) {
  return {
    enabled: booleanEnv(env.AGNES_ENABLED, false),
    apiKey: String(env.AGNES_API_KEY || '').trim(),
    baseUrl: cleanBaseUrl(env.AGNES_BASE_URL),
    imageModel: String(env.AGNES_IMAGE_MODEL || DEFAULT_IMAGE_MODEL).trim(),
    videoModel: String(env.AGNES_VIDEO_MODEL || DEFAULT_VIDEO_MODEL).trim(),
    timeoutMs: boundedInteger(env.AGNES_TIMEOUT_MS, 120_000, 5_000, 300_000),
    diagnosticTimeoutMs: boundedInteger(env.AGNES_DIAGNOSTIC_TIMEOUT_MS, 15_000, 2_000, 60_000),
    pollIntervalMs: boundedInteger(env.AGNES_VIDEO_POLL_INTERVAL_MS, 5_000, 1_000, 60_000),
    pollTimeoutMs: boundedInteger(env.AGNES_VIDEO_POLL_TIMEOUT_MS, 600_000, 30_000, 1_800_000),
    smokeTestsEnabled: booleanEnv(env.AGNES_SMOKE_TESTS_ENABLED, false),
  };
}

export function isAgnesConfigured(env = process.env) {
  const config = getAgnesConfig(env);
  return config.enabled && config.apiKey.length > 0;
}

function requireConfig(env, { allowDisabled = false } = {}) {
  const config = getAgnesConfig(env);
  if (!allowDisabled && !config.enabled) {
    throw new AgnesApiError('A geração pela Agnes ainda não está ativada.', { code: 'disabled' });
  }
  if (!config.apiKey) {
    throw new AgnesApiError('A chave da Agnes ainda não foi configurada.', { code: 'missing_api_key' });
  }
  return config;
}

function requestSignal(timeoutMs, externalSignal) {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  return externalSignal ? AbortSignal.any([externalSignal, timeoutSignal]) : timeoutSignal;
}

function promptValue(value) {
  const prompt = String(value || '').trim();
  if (!prompt) throw new AgnesApiError('Descreva o conteúdo que deseja gerar.', { code: 'invalid_prompt' });
  if (prompt.length > 8_000) throw new AgnesApiError('A descrição excede o limite de 8.000 caracteres.', { code: 'invalid_prompt' });
  return prompt;
}

function isPrivateHostname(hostname) {
  const h = String(hostname || '').toLowerCase();
  if (['localhost', '127.0.0.1', '::1'].includes(h) || h.endsWith('.local')) return true;
  if (/^10\./.test(h) || /^192\.168\./.test(h) || /^169\.254\./.test(h)) return true;
  const match = h.match(/^172\.(\d+)\./);
  return !!match && Number(match[1]) >= 16 && Number(match[1]) <= 31;
}

function publicImageReference(value) {
  const image = String(value || '').trim();
  if (!image) return null;
  if (/^data:image\/(?:png|jpeg|jpg|webp);base64,/i.test(image)) {
    if (image.length > 14_000_000) throw new AgnesApiError('A imagem de referência excede o limite local.', { code: 'invalid_image' });
    return image;
  }
  let url;
  try { url = new URL(image); } catch { throw new AgnesApiError('A imagem de referência precisa ser uma URL pública HTTPS.', { code: 'invalid_image' }); }
  if (url.protocol !== 'https:' || url.username || url.password || isPrivateHostname(url.hostname)) {
    throw new AgnesApiError('A imagem de referência precisa ser uma URL pública HTTPS.', { code: 'invalid_image' });
  }
  return url.toString();
}

function mediaUrl(value, label) {
  let url;
  try { url = new URL(String(value || '')); } catch { throw new AgnesApiError(`A Agnes não retornou uma URL válida para ${label}.`, { code: 'invalid_response' }); }
  if (url.protocol !== 'https:') throw new AgnesApiError(`A Agnes retornou uma URL insegura para ${label}.`, { code: 'invalid_response' });
  return url.toString();
}

function safeApiMessage(payload, status) {
  const candidate = payload?.error?.message || payload?.message || payload?.detail;
  const text = typeof candidate === 'string' ? candidate.trim().slice(0, 300) : '';
  if (status === 401) return 'A Agnes recusou a credencial configurada.';
  if (status === 429) return 'O limite de uso da Agnes foi atingido. Tente novamente mais tarde.';
  if (status === 503) return 'A Agnes está ocupada no momento. Tente novamente mais tarde.';
  return text || `A Agnes retornou o status ${status}.`;
}

async function requestAgnes(path, {
  method = 'GET', body, env = process.env, fetchImpl = fetch, timeoutMs,
  signal: externalSignal, allowDisabled = false, acceptedStatuses = [],
} = {}) {
  const config = requireConfig(env, { allowDisabled });
  const signal = requestSignal(timeoutMs || config.timeoutMs, externalSignal);
  let response;
  try {
    response = await fetchImpl(`${config.baseUrl}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        Accept: 'application/json',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal,
    });
  } catch (error) {
    const cancelled = externalSignal?.aborted;
    const timedOut = !cancelled && (error?.name === 'TimeoutError' || error?.name === 'AbortError');
    throw new AgnesApiError(
      cancelled ? 'A operação com a Agnes foi cancelada.'
        : timedOut ? 'A Agnes demorou além do limite configurado.'
          : 'Não foi possível conectar à Agnes.',
      { code: cancelled ? 'cancelled' : timedOut ? 'timeout' : 'connection_error', retryable: !cancelled },
    );
  }

  let text;
  try {
    text = await response.text();
  } catch (error) {
    const cancelled = externalSignal?.aborted;
    throw new AgnesApiError(
      cancelled ? 'A operação com a Agnes foi cancelada.' : 'A resposta da Agnes foi interrompida.',
      { code: cancelled ? 'cancelled' : 'connection_error', retryable: !cancelled },
    );
  }
  let payload = {};
  if (text) {
    try { payload = JSON.parse(text); } catch {
      throw new AgnesApiError('A Agnes retornou uma resposta inválida.', { status: response.status, code: 'invalid_response' });
    }
  }
  if (!response.ok && !acceptedStatuses.includes(response.status)) {
    throw new AgnesApiError(safeApiMessage(payload, response.status), {
      status: response.status,
      code: 'api_error',
      retryable: response.status === 429 || response.status >= 500,
    });
  }
  return { payload, config, status: response.status };
}

export async function diagnoseAgnesConnection(options = {}) {
  let config;
  try {
    config = getAgnesConfig(options.env);
    if (!config.apiKey) {
      return {
        ok: false, reachable: false, authenticated: false, ready: false,
        enabled: config.enabled, code: 'missing_api_key',
        message: 'A chave da Agnes ainda não foi configurada.',
      };
    }

    const diagnosticId = `video_samuel_diagnostic_${Date.now().toString(36)}`;
    const { status } = await requestAgnes(`/agnesapi?video_id=${encodeURIComponent(diagnosticId)}`, {
      ...options,
      timeoutMs: options.timeoutMs || config.diagnosticTimeoutMs,
      allowDisabled: true,
      acceptedStatuses: [404],
    });
    const authenticated = status === 404 || (status >= 200 && status < 300);
    return {
      ok: authenticated,
      reachable: true,
      authenticated,
      ready: authenticated && config.enabled,
      enabled: config.enabled,
      code: authenticated ? (config.enabled ? 'ready' : 'activation_required') : 'unexpected_response',
      imageModel: config.imageModel,
      videoModel: config.videoModel,
      checkedAt: new Date().toISOString(),
      message: authenticated
        ? (config.enabled ? 'A Agnes está pronta para gerar imagens e vídeos.' : 'Conexão e chave validadas. Falta apenas ativar a Agnes.')
        : 'A Agnes respondeu, mas a credencial não pôde ser confirmada.',
    };
  } catch (error) {
    return {
      ok: false,
      reachable: !['connection_error', 'timeout'].includes(error?.code),
      authenticated: false,
      ready: false,
      enabled: config?.enabled || false,
      code: error?.status === 401 ? 'invalid_api_key' : (error?.code || 'diagnostic_error'),
      checkedAt: new Date().toISOString(),
      message: error?.message || 'Não foi possível verificar a conexão com a Agnes.',
    };
  }
}

export async function generateAgnesImage(input, options = {}) {
  const config = requireConfig(options.env);
  const size = String(input?.size || '1K').toUpperCase();
  const ratio = String(input?.ratio || '1:1');
  if (!IMAGE_SIZES.has(size)) throw new AgnesApiError('Escolha uma qualidade entre 1K, 2K, 3K ou 4K.', { code: 'invalid_size' });
  if (!IMAGE_RATIOS.has(ratio)) throw new AgnesApiError('A proporção de imagem solicitada não é suportada.', { code: 'invalid_ratio' });

  const body = {
    model: config.imageModel,
    prompt: promptValue(input?.prompt),
    size,
    ratio,
    extra_body: { response_format: 'url' },
  };
  const reference = publicImageReference(input?.image);
  if (reference) body.extra_body.image = [reference];

  const { payload } = await requestAgnes('/v1/images/generations', {
    ...options,
    method: 'POST',
    body,
  });
  const results = Array.isArray(payload?.data) ? payload.data : [];
  const images = results.map(item => item?.url).filter(Boolean).map(url => mediaUrl(url, 'a imagem'));
  if (!images.length) throw new AgnesApiError('A Agnes concluiu a solicitação sem retornar a imagem.', { code: 'invalid_response' });
  return {
    success: true,
    provider: 'agnes',
    type: 'image',
    status: 'completed',
    imageUrl: images[0],
    images,
    model: config.imageModel,
    createdAt: payload?.created || null,
  };
}

function videoInteger(value, fallback, min, max, label) {
  const parsed = value === undefined ? fallback : Number(value);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new AgnesApiError(`${label} está fora do limite aceito.`, { code: 'invalid_video_parameter' });
  }
  return parsed;
}

export async function createAgnesVideo(input, options = {}) {
  const config = requireConfig(options.env);
  const numFrames = videoInteger(input?.numFrames, 121, 1, 441, 'A quantidade de frames');
  const frameRate = videoInteger(input?.frameRate, 24, 1, 60, 'A taxa de frames');
  if ((numFrames - 1) % 8 !== 0) {
    throw new AgnesApiError('A quantidade de frames precisa seguir a regra 8n + 1.', { code: 'invalid_video_parameter' });
  }
  const body = {
    model: config.videoModel,
    prompt: promptValue(input?.prompt),
    width: videoInteger(input?.width, 1152, 256, 4096, 'A largura'),
    height: videoInteger(input?.height, 768, 256, 4096, 'A altura'),
    num_frames: numFrames,
    frame_rate: frameRate,
  };
  if (input?.seed !== undefined) body.seed = videoInteger(input.seed, 0, 0, 2_147_483_647, 'A semente');
  if (input?.negativePrompt) body.negative_prompt = String(input.negativePrompt).trim().slice(0, 4_000);
  const reference = publicImageReference(input?.image);
  if (reference) {
    body.image = reference;
    body.mode = 'ti2vid';
  }

  const { payload } = await requestAgnes('/v1/videos', { ...options, method: 'POST', body });
  const videoId = String(payload?.video_id || '').trim();
  if (!videoId) throw new AgnesApiError('A Agnes não retornou o identificador do vídeo.', { code: 'invalid_response' });
  return {
    success: true,
    provider: 'agnes',
    type: 'video',
    status: VIDEO_STATUSES.has(payload?.status) ? payload.status : 'queued',
    progress: Number.isFinite(payload?.progress) ? payload.progress : 0,
    videoId,
    taskId: payload?.task_id || payload?.id || null,
    seconds: payload?.seconds || null,
    size: payload?.size || null,
    model: config.videoModel,
  };
}

export async function getAgnesVideo(videoId, options = {}) {
  const id = String(videoId || '').trim();
  if (!/^(?:video|task)_[A-Za-z0-9_-]+$/.test(id)) {
    throw new AgnesApiError('O identificador do vídeo é inválido.', { code: 'invalid_video_id' });
  }
  const path = id.startsWith('task_')
    ? `/v1/videos/${encodeURIComponent(id)}`
    : `/agnesapi?video_id=${encodeURIComponent(id)}`;
  const { payload, config } = await requestAgnes(path, options);
  const status = VIDEO_STATUSES.has(payload?.status) ? payload.status : 'in_progress';
  const outputUrl = payload?.url || payload?.metadata?.url;
  const videoUrl = status === 'completed' && outputUrl ? mediaUrl(outputUrl, 'o vídeo') : null;
  return {
    success: status !== 'failed',
    provider: 'agnes',
    type: 'video',
    status,
    progress: Number.isFinite(payload?.progress) ? Math.min(100, Math.max(0, payload.progress)) : null,
    videoId: payload?.video_id || id,
    taskId: payload?.task_id || payload?.id || null,
    videoUrl,
    seconds: payload?.seconds || null,
    size: payload?.size || null,
    model: payload?.model || config.videoModel,
    message: status === 'failed' ? 'A Agnes não conseguiu gerar o vídeo.' : undefined,
  };
}

function abortableDelay(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new AgnesApiError('A operação com a Agnes foi cancelada.', { code: 'cancelled' }));
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(new AgnesApiError('A operação com a Agnes foi cancelada.', { code: 'cancelled' }));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export async function waitForAgnesVideo(videoId, options = {}) {
  const config = requireConfig(options.env);
  const startedAt = Date.now();
  while (Date.now() - startedAt < config.pollTimeoutMs) {
    const result = await getAgnesVideo(videoId, options);
    if (result.status === 'completed' || result.status === 'failed') return result;
    await abortableDelay(config.pollIntervalMs, options.signal);
  }
  throw new AgnesApiError('O vídeo continua em produção. Consulte novamente em alguns instantes.', {
    code: 'poll_timeout',
    retryable: true,
  });
}

export const AGNES_IMAGE_SIZES = [...IMAGE_SIZES];
export const AGNES_IMAGE_RATIOS = [...IMAGE_RATIOS];
