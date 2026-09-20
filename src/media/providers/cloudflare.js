/**
 * Cloudflare Workers AI Media Provider — geração de IMAGEM 100% free.
 *
 * Free tier oficial: 10.000 "neurons"/dia (uma imagem flux-schnell custa ~50-200
 * neurons → dezenas de imagens por dia sem pagar nada).
 * Requer conta free em cloudflare.com:
 *   1. Account ID (painel → Workers & Pages → canto direito)
 *   2. API Token (My Profile → API Tokens → permissão "Workers AI: Edit" ou "Run")
 *
 * ENV:
 *   CLOUDFLARE_API_TOKEN=...
 *   CLOUDFLARE_ACCOUNT_ID=...
 *   CLOUDFLARE_IMAGE_MODEL=@cf/black-forest-labs/flux-1-schnell
 *   CLOUDFLARE_MEDIA_TIMEOUT_MS=90000
 */

export class CloudflareMediaError extends Error {
  constructor(message, { status = 0, code = 'cloudflare_media_error', retryable = false } = {}) {
    super(message);
    this.name = 'CloudflareMediaError';
    this.status = status;
    this.code = code;
    this.retryable = retryable;
  }
}

export function isCloudflareMediaConfigured(env = process.env) {
  return Boolean(String(env.CLOUDFLARE_API_TOKEN || '').trim() && String(env.CLOUDFLARE_ACCOUNT_ID || '').trim());
}

/**
 * Gera uma imagem e devolve Data URI (a mídia vai direto pro store local do Samuel).
 */
export async function generateCloudflareImage({ prompt }, { env = process.env, signal, fetchImpl = fetch } = {}) {
  if (!isCloudflareMediaConfigured(env)) {
    throw new CloudflareMediaError('Cloudflare Workers AI não configurado (CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID).', { code: 'disabled' });
  }
  const cleanPrompt = String(prompt || '').trim();
  if (!cleanPrompt) throw new CloudflareMediaError('Descreva a imagem desejada.', { code: 'invalid_prompt' });

  const accountId = String(env.CLOUDFLARE_ACCOUNT_ID).trim();
  const model = String(env.CLOUDFLARE_IMAGE_MODEL || '@cf/black-forest-labs/flux-1-schnell').trim();
  const timeoutMs = Math.max(15_000, Number(env.CLOUDFLARE_MEDIA_TIMEOUT_MS) || 90_000);
  const url = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/run/${model}`;

  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const finalSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;

  let response;
  try {
    response = await fetchImpl(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${String(env.CLOUDFLARE_API_TOKEN).trim()}`,
        'Content-Type': 'application/json',
        Accept: 'application/json, image/*',
      },
      body: JSON.stringify({ prompt: cleanPrompt, steps: 4 }),
      signal: finalSignal,
    });
  } catch (error) {
    const cancelled = signal?.aborted;
    throw new CloudflareMediaError(
      cancelled ? 'Geração cancelada.' : 'Não foi possível conectar ao Workers AI da Cloudflare.',
      { code: cancelled ? 'cancelled' : 'connection_error', retryable: !cancelled },
    );
  }

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    const code = response.status === 429 ? 'rate_limited' : 'http_error';
    throw new CloudflareMediaError(`Cloudflare Workers AI HTTP ${response.status}: ${detail.slice(0, 200)}`, {
      status: response.status,
      code,
      retryable: response.status === 429 || response.status >= 500,
    });
  }

  const contentType = String(response.headers.get('content-type') || '').toLowerCase();

  // flux-1-schnell responde JSON { result: { image: "<base64>" } }
  if (contentType.includes('application/json')) {
    const data = await response.json().catch(() => null);
    const b64 = data?.result?.image || data?.result?.images?.[0] || null;
    if (!b64) {
      throw new CloudflareMediaError('Workers AI não devolveu uma imagem válida.', { code: 'invalid_response' });
    }
    return {
      imageUrl: `data:image/jpeg;base64,${b64}`,
      provider: 'cloudflare',
      model,
      prompt: cleanPrompt,
      type: 'image',
      status: 'completed',
    };
  }

  // Modelos binários (SDXL etc.) devolvem os bytes da imagem direto
  const buffer = Buffer.from(await response.arrayBuffer());
  if (!buffer.length) {
    throw new CloudflareMediaError('Workers AI devolveu resposta vazia.', { code: 'invalid_response' });
  }
  const mime = contentType.includes('png') ? 'image/png' : 'image/jpeg';
  return {
    imageUrl: `data:${mime};base64,${buffer.toString('base64')}`,
    provider: 'cloudflare',
    model,
    prompt: cleanPrompt,
    type: 'image',
    status: 'completed',
  };
}

export default { CloudflareMediaError, isCloudflareMediaConfigured, generateCloudflareImage };
