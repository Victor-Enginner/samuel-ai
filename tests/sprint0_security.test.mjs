import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import {
  RateLimiter,
  RequestError,
  applyCors,
  applySecurityHeaders,
  createSecurityContext,
  readJsonBody,
  redactSecrets,
} from '../src/security/httpSecurity.js';

function request({ headers = {}, encrypted = false } = {}) {
  return { headers, socket: { encrypted, remoteAddress: '127.0.0.1' } };
}

function response() {
  const headers = new Map();
  return {
    headers,
    setHeader(name, value) { headers.set(name.toLowerCase(), value); },
  };
}

function bodyRequest(value, headers = {}) {
  const stream = Readable.from([Buffer.from(value)]);
  stream.headers = headers;
  return stream;
}

const local = createSecurityContext({
  PORT: '5070',
  HTTPS_PORT: '5443',
  SAMUEL_BIND_HOST: '0.0.0.0',
  SAMUEL_ALLOW_LAN: 'false',
  SAMUEL_LOCAL_AUTH_TOKEN: 'token-seguro-com-mais-de-24-caracteres',
});
assert.equal(local.bindHost, '127.0.0.1', 'bind inseguro deve voltar para loopback');
assert.equal(local.allowLan, false);
assert.ok(local.isAllowedOrigin('http://localhost:5070'));
assert.ok(!local.isAllowedOrigin('https://site-malicioso.example'));

const lan = createSecurityContext({
  SAMUEL_BIND_HOST: '0.0.0.0',
  SAMUEL_ALLOW_LAN: 'true',
  SAMUEL_LOCAL_AUTH_TOKEN: 'token-seguro-com-mais-de-24-caracteres',
  SAMUEL_ALLOWED_ORIGINS: 'http://192.168.1.10:5070',
});
assert.equal(lan.bindHost, '0.0.0.0', 'LAN explícita deve respeitar o bind configurado');
assert.ok(lan.isAllowedOrigin('http://192.168.1.10:5070'));

assert.ok(local.isAuthorized(request({ headers: { 'x-samuel-token': local.token } }), { allowCookie: false }));
assert.ok(local.isAuthorized(request({ headers: { authorization: `Bearer ${local.token}` } })));
assert.ok(local.isAuthorized(request({ headers: { cookie: `foo=1; samuel_auth=${encodeURIComponent(local.token)}` } })));
assert.ok(!local.isAuthorized(request({ headers: { 'x-samuel-token': 'incorreto' } })));

const corsRes = response();
assert.ok(applyCors(request({ headers: { origin: 'http://localhost:5070' } }), corsRes, local));
assert.equal(corsRes.headers.get('access-control-allow-origin'), 'http://localhost:5070');
assert.notEqual(corsRes.headers.get('access-control-allow-origin'), '*');
assert.ok(!applyCors(request({ headers: { origin: 'https://site-malicioso.example' } }), response(), local));

const secureRes = response();
applySecurityHeaders(secureRes);
assert.equal(secureRes.headers.get('x-frame-options'), 'DENY');
assert.match(secureRes.headers.get('content-security-policy'), /frame-ancestors 'none'/);
assert.match(secureRes.headers.get('content-security-policy'), /media-src 'self' blob: https:/);

const parsed = await readJsonBody(bodyRequest('{"ok":true}', { 'content-length': '11' }), { maxBytes: 64 });
assert.deepEqual(parsed, { ok: true });
await assert.rejects(
  () => readJsonBody(bodyRequest('{"payload":"grande"}', { 'content-length': '999' }), { maxBytes: 32 }),
  err => err instanceof RequestError && err.statusCode === 413,
);
await assert.rejects(
  () => readJsonBody(bodyRequest('{invalido}', {}), { maxBytes: 64 }),
  err => err instanceof RequestError && err.statusCode === 400,
);

const limiter = new RateLimiter();
assert.ok(limiter.consume('local', { max: 2, windowMs: 1000 }).allowed);
assert.ok(limiter.consume('local', { max: 2, windowMs: 1000 }).allowed);
assert.ok(!limiter.consume('local', { max: 2, windowMs: 1000 }).allowed);

const redacted = redactSecrets({
  apiKey: 'segredo-real',
  nested: { authorization: 'Bearer abcdefghijklmnop', safe: 'ok' },
  message: 'Use Bearer abcdefghijklmnop e sk-1234567890abcdef',
});
assert.equal(redacted.apiKey, '[REDACTED]');
assert.equal(redacted.nested.authorization, '[REDACTED]');
assert.equal(redacted.nested.safe, 'ok');
assert.ok(!JSON.stringify(redacted).includes('abcdefghijklmnop'));
assert.ok(!JSON.stringify(redacted).includes('sk-1234567890abcdef'));

console.log('Sprint 0 security OK');
