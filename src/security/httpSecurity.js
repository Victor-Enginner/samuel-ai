import { randomBytes, timingSafeEqual } from 'crypto';

export const DEFAULT_JSON_LIMIT = 256 * 1024;
export const DEFAULT_UPLOAD_LIMIT = 10 * 1024 * 1024;
export const DEFAULT_WS_LIMIT = 1024 * 1024;

const AUTH_COOKIE = 'samuel_auth';
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);

function envBool(value, fallback = false) {
  if (value == null || value === '') return fallback;
  return String(value).trim().toLowerCase() === 'true';
}

function safeEqual(left, right) {
  const a = Buffer.from(String(left || ''));
  const b = Buffer.from(String(right || ''));
  return a.length === b.length && timingSafeEqual(a, b);
}

function parseCookies(header = '') {
  const cookies = {};
  for (const part of String(header).split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (!key) continue;
    try { cookies[key] = decodeURIComponent(value); } catch { cookies[key] = value; }
  }
  return cookies;
}

function normalizeOrigin(value) {
  try { return new URL(value).origin; } catch { return null; }
}

export function createSecurityContext(env = process.env, ports = {}) {
  const httpPort = Number(ports.httpPort || env.PORT) || 5070;
  const httpsPort = Number(ports.httpsPort || env.HTTPS_PORT) || 5443;
  const allowLan = envBool(env.SAMUEL_ALLOW_LAN, false);
  const requestedHost = String(env.SAMUEL_BIND_HOST || '').trim();

  let bindHost = requestedHost || '127.0.0.1';
  if (!allowLan && !LOOPBACK_HOSTS.has(bindHost.toLowerCase())) bindHost = '127.0.0.1';

  const configuredToken = String(env.SAMUEL_LOCAL_AUTH_TOKEN || '').trim();
  const token = configuredToken || randomBytes(32).toString('base64url');
  const tokenGenerated = !configuredToken;

  // Se não houver token fixo configurado e SAMUEL_DISABLE_AUTH=true (ou SAMUEL_REQUIRE_AUTH=false),
  // o acesso local no localhost fica livre sem exigir senha/código.
  const disableAuth = (envBool(env.SAMUEL_DISABLE_AUTH, false) || String(env.SAMUEL_REQUIRE_AUTH || '').toLowerCase() === 'false') && tokenGenerated;

  const allowedOrigins = new Set([
    `http://localhost:${httpPort}`,
    `http://127.0.0.1:${httpPort}`,
    `https://localhost:${httpsPort}`,
    `https://127.0.0.1:${httpsPort}`,
  ]);
  for (const item of String(env.SAMUEL_ALLOWED_ORIGINS || '').split(',')) {
    const origin = normalizeOrigin(item.trim());
    if (origin) allowedOrigins.add(origin);
  }

  function isAllowedOrigin(origin) {
    if (!origin) return true; // CLI/native clients still need the access token.
    const normalized = normalizeOrigin(origin);
    return !!normalized && allowedOrigins.has(normalized);
  }

  function tokenFromRequest(req, { allowCookie = true } = {}) {
    const direct = req.headers['x-samuel-token'];
    if (direct) return String(direct);
    const authorization = String(req.headers.authorization || '');
    if (/^Bearer\s+/i.test(authorization)) return authorization.replace(/^Bearer\s+/i, '').trim();
    if (allowCookie) return parseCookies(req.headers.cookie)[AUTH_COOKIE] || '';
    return '';
  }

  function isAuthorized(req, options) {
    if (disableAuth) return true;
    return safeEqual(tokenFromRequest(req, options), token);
  }

  function setSessionCookie(req, res) {
    const secure = !!req.socket.encrypted;
    const attrs = [
      `${AUTH_COOKIE}=${encodeURIComponent(token)}`,
      'HttpOnly',
      'SameSite=Strict',
      'Path=/',
      'Max-Age=28800',
    ];
    if (secure) attrs.push('Secure');
    res.setHeader('Set-Cookie', attrs.join('; '));
  }

  return {
    allowLan,
    allowedOrigins,
    bindHost,
    disableAuth,
    isAllowedOrigin,
    isAuthorized,
    setSessionCookie,
    token,
    tokenGenerated,
  };
}

export function applySecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), geolocation=(), microphone=(self)');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self' https://cdnjs.cloudflare.com https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob: https:; media-src 'self' blob: https:; connect-src 'self' ws: wss:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'",
  );
}

export function applyCors(req, res, security) {
  const origin = req.headers.origin;
  if (!origin) return true;
  if (!security.isAllowedOrigin(origin)) return false;
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Samuel-Token');
  res.setHeader('Vary', 'Origin');
  return true;
}

export class RequestError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.statusCode = statusCode;
  }
}

export async function readRequestBody(req, { maxBytes = DEFAULT_JSON_LIMIT, timeoutMs = 15_000 } = {}) {
  const declared = Number(req.headers['content-length'] || 0);
  if (declared > maxBytes) throw new RequestError(413, 'A requisição excede o limite permitido.');

  return new Promise((resolve, reject) => {
    const chunks = [];
    let received = 0;
    let settled = false;

    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn(value);
    };

    const timer = setTimeout(() => {
      finish(reject, new RequestError(408, 'A requisição demorou demais.'));
      req.removeAllListeners('data');
      req.resume();
    }, timeoutMs);

    req.on('data', chunk => {
      if (settled) return;
      received += chunk.length;
      if (received > maxBytes) {
        finish(reject, new RequestError(413, 'A requisição excede o limite permitido.'));
        req.removeAllListeners('data');
        req.resume();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => finish(resolve, Buffer.concat(chunks)));
    req.on('aborted', () => finish(reject, new RequestError(400, 'A requisição foi interrompida.')));
    req.on('error', err => finish(reject, err));
  });
}

export async function readJsonBody(req, options) {
  const raw = await readRequestBody(req, options);
  if (!raw.length) return {};
  try { return JSON.parse(raw.toString('utf8')); }
  catch { throw new RequestError(400, 'JSON inválido.'); }
}

export class RateLimiter {
  constructor() {
    this.buckets = new Map();
  }

  consume(key, { max, windowMs }) {
    const now = Date.now();
    const current = this.buckets.get(key);
    if (!current || now >= current.resetAt) {
      this.buckets.set(key, { count: 1, resetAt: now + windowMs });
      this.cleanup(now);
      return { allowed: true, remaining: Math.max(0, max - 1), retryAfterMs: 0 };
    }
    current.count++;
    return {
      allowed: current.count <= max,
      remaining: Math.max(0, max - current.count),
      retryAfterMs: Math.max(0, current.resetAt - now),
    };
  }

  cleanup(now = Date.now()) {
    if (this.buckets.size < 500) return;
    for (const [key, bucket] of this.buckets) {
      if (now >= bucket.resetAt) this.buckets.delete(key);
    }
  }
}

const SECRET_KEY = /(api[_-]?key|authorization|token|password|secret|cookie)/i;
const BEARER = /Bearer\s+[A-Za-z0-9._~+\/-]{8,}/gi;
const KEY_LIKE = /\b(?:sk[-_]|gsk_|hf_|npg_)[A-Za-z0-9._-]{8,}\b/g;

export function redactSecrets(value, seen = new WeakSet()) {
  if (typeof value === 'string') return value.replace(BEARER, 'Bearer [REDACTED]').replace(KEY_LIKE, '[REDACTED]');
  if (value == null || typeof value !== 'object') return value;
  if (seen.has(value)) return '[CIRCULAR]';
  seen.add(value);
  if (Array.isArray(value)) return value.map(item => redactSecrets(item, seen));
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [
    key,
    SECRET_KEY.test(key) ? '[REDACTED]' : redactSecrets(item, seen),
  ]));
}
