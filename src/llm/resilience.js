export class ProviderTimeoutError extends Error {
  constructor(provider, timeoutMs) {
    super(`${provider} excedeu ${timeoutMs}ms`);
    this.name = 'ProviderTimeoutError';
    this.code = 'PROVIDER_TIMEOUT';
    this.provider = provider;
    this.timeoutMs = timeoutMs;
  }
}

export class RoutingDeadlineError extends Error {
  constructor(deadlineMs) {
    super(`O limite total de ${deadlineMs}ms do roteamento foi atingido.`);
    this.name = 'RoutingDeadlineError';
    this.code = 'ROUTING_DEADLINE';
    this.deadlineMs = deadlineMs;
  }
}

export function routingMode(env = process.env, forceLocal = false) {
  if (forceLocal) return 'local';
  const configured = String(env.ROUTING_MODE || '').trim().toLowerCase();
  if (['cloud', 'local', 'hybrid'].includes(configured)) return configured;
  return String(env.OLLAMA_FIRST || '').toLowerCase() === 'true' ? 'local' : 'hybrid';
}

export function isLocalProvider(providerOrName) {
  const name = typeof providerOrName === 'string' ? providerOrName : providerOrName?.name;
  return String(name || '').startsWith('ollama') || name === 'odysseus';
}

export function envInteger(name, fallback, { env = process.env, min = 1, max = Number.MAX_SAFE_INTEGER } = {}) {
  const value = Number.parseInt(env[name], 10);
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

export function classifyProviderError(error) {
  const message = String(error?.message || '').toLowerCase();
  const status = Number(error?.status || message.match(/http\s+(\d{3})/)?.[1] || 0);
  if (error?.code === 'PROVIDER_TIMEOUT' || error?.name === 'TimeoutError' || /timeout|timed out|excedeu/.test(message)) return 'timeout';
  if (status === 429 || /rate limit|quota|too many/.test(message)) return 'rate_limit';
  if (status === 401 || status === 403 || /unauthorized|forbidden|credential|api key/.test(message)) return 'auth';
  if (status === 404 || /model.*not found|invalid model|unknown model/.test(message)) return 'invalid_request';
  if (status >= 500 || /econnrefused|enotfound|fetch failed|network|socket|connection/.test(message)) return 'unavailable';
  if (error?.name === 'AbortError' || error?.code === 'ABORT_ERR') return 'cancelled';
  return 'unknown';
}

export function cooldownForFailure(error, consecutiveFailures = 1) {
  const type = classifyProviderError(error);
  if (type === 'cancelled') return 0;
  if (type === 'rate_limit') return Math.min(30 * 60_000, Math.max(15_000, Number(error?.retryAfter) || 60_000));
  if (type === 'auth') return 10 * 60_000;
  if (type === 'invalid_request') return 15 * 60_000;
  const base = type === 'timeout' || type === 'unavailable' ? 5_000 : 10_000;
  return Math.min(5 * 60_000, base * (2 ** Math.max(0, consecutiveFailures - 1)));
}

export function createAbortError(reason = 'Operação cancelada.') {
  const error = new Error(reason);
  error.name = 'AbortError';
  error.code = 'ABORT_ERR';
  return error;
}

/** Executa uma tentativa com timeout real, mesmo se o provider ignorar o signal. */
export async function runProviderAttempt(providerName, operation, { signal, timeoutMs }) {
  if (signal?.aborted) throw createAbortError();
  const controller = new AbortController();
  let timer;
  let onAbort;
  const abortPromise = new Promise((_, reject) => {
    onAbort = () => {
      controller.abort(signal?.reason);
      reject(createAbortError());
    };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    timer = setTimeout(() => {
      const error = new ProviderTimeoutError(providerName, timeoutMs);
      controller.abort(error);
      reject(error);
    }, timeoutMs);
    timer.unref?.();
  });
  try {
    return await Promise.race([operation(controller.signal), abortPromise]);
  } finally {
    if (timer) clearTimeout(timer);
    if (signal && onAbort) signal.removeEventListener('abort', onAbort);
  }
}

export async function runProviderChain({
  providers,
  invoke,
  signal,
  deadlineMs,
  timeoutFor,
  isCooling = () => false,
  onSkip = () => {},
  onAttempt = () => {},
  onSuccess = () => {},
  onFailure = () => {},
  onCancelled = () => {},
}) {
  const startedAt = Date.now();
  const errors = [];
  for (const provider of providers) {
    if (signal?.aborted) throw createAbortError();
    if (isCooling(provider)) { onSkip(provider); continue; }
    const remainingMs = deadlineMs - (Date.now() - startedAt);
    if (remainingMs <= 0) {
      const error = new RoutingDeadlineError(deadlineMs);
      error.errors = errors;
      throw error;
    }
    const timeoutMs = Math.max(1, Math.min(timeoutFor(provider), remainingMs));
    onAttempt(provider, { timeoutMs, remainingMs });
    const attemptStarted = Date.now();
    try {
      const result = await runProviderAttempt(provider.name, attemptSignal =>
        invoke(provider, { signal: attemptSignal, timeoutMs }), { signal, timeoutMs });
      onSuccess(provider, { latencyMs: Date.now() - attemptStarted }, result);
      return result;
    } catch (error) {
      if (signal?.aborted || classifyProviderError(error) === 'cancelled') {
        onCancelled(provider, error, { latencyMs: Date.now() - attemptStarted });
        throw createAbortError();
      }
      errors.push({ provider: provider.name, message: String(error?.message || error).slice(0, 160) });
      onFailure(provider, error, { latencyMs: Date.now() - attemptStarted, errors: [...errors] });
    }
  }
  const error = new Error(`Todos os providers falharam:\n${errors.map(item => `${item.provider}: ${item.message}`).join('\n')}`);
  error.code = 'ALL_PROVIDERS_FAILED';
  error.errors = errors;
  throw error;
}
