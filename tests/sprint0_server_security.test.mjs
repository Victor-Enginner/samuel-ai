import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import WebSocket from 'ws';

const root = resolve(import.meta.dirname, '..');
const port = 15070;
const httpsPort = 15443;
const token = 'sprint0-token-de-integracao-123456789';
const origin = `http://localhost:${port}`;
const base = `http://127.0.0.1:${port}`;

let output = '';
const child = spawn(process.execPath, ['src/server.js'], {
  cwd: root,
  windowsHide: true,
  env: {
    ...process.env,
    PORT: String(port),
    HTTPS_PORT: String(httpsPort),
    SAMUEL_BIND_HOST: '127.0.0.1',
    SAMUEL_ALLOW_LAN: 'false',
    SAMUEL_LOCAL_AUTH_TOKEN: token,
    SAMUEL_ALLOWED_ORIGINS: '',
    OLLAMA_WARMUP: 'false',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
child.stdout.on('data', chunk => { output = (output + chunk.toString()).slice(-8000); });
child.stderr.on('data', chunk => { output = (output + chunk.toString()).slice(-8000); });

async function waitForHealth() {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    if (child.exitCode != null) throw new Error(`Servidor encerrou durante o boot:\n${output}`);
    try {
      const response = await fetch(`${base}/health`);
      if (response.ok) return;
    } catch { /* servidor ainda iniciando */ }
    await new Promise(resolveWait => setTimeout(resolveWait, 200));
  }
  throw new Error(`Servidor não iniciou no prazo:\n${output}`);
}

function wsStatus(headers = {}) {
  return new Promise((resolveStatus, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}?sessionId=s_security_123456`, { headers });
    const timer = setTimeout(() => { ws.terminate(); reject(new Error('Timeout no WebSocket')); }, 5000);
    ws.once('open', () => { clearTimeout(timer); ws.close(); resolveStatus(101); });
    ws.once('unexpected-response', (_req, res) => {
      clearTimeout(timer);
      res.resume();
      resolveStatus(res.statusCode);
    });
    ws.once('error', err => {
      if (err.message.includes('Unexpected server response')) return;
      clearTimeout(timer);
      reject(err);
    });
  });
}

async function stopServer() {
  if (child.exitCode != null) return;
  child.kill();
  await Promise.race([
    new Promise(resolveExit => child.once('exit', resolveExit)),
    new Promise(resolveWait => setTimeout(resolveWait, 3000)),
  ]);
  if (child.exitCode == null) child.kill('SIGKILL');
}

try {
  await waitForHealth();

  const health = await fetch(`${base}/health`);
  assert.equal(health.status, 200);
  const healthBody = await health.json();
  assert.equal(healthBody.status, 'ok');
  assert.ok(!('providers' in healthBody), 'health público não deve expor providers');
  assert.ok(!('tools' in healthBody), 'health público não deve expor tools');

  const unauthenticated = await fetch(`${base}/api/settings`);
  assert.equal(unauthenticated.status, 401);

  const blockedOrigin = await fetch(`${base}/api/auth/bootstrap`, {
    method: 'POST',
    headers: { Origin: 'https://site-malicioso.example', 'X-Samuel-Token': token },
  });
  assert.equal(blockedOrigin.status, 403);

  const bootstrap = await fetch(`${base}/api/auth/bootstrap`, {
    method: 'POST',
    headers: { Origin: origin, 'X-Samuel-Token': token },
  });
  assert.equal(bootstrap.status, 200);
  const cookie = bootstrap.headers.get('set-cookie');
  assert.match(cookie || '', /samuel_auth=/);
  assert.match(cookie || '', /HttpOnly/i);
  assert.match(cookie || '', /SameSite=Strict/i);

  const authenticated = await fetch(`${base}/api/settings`, {
    headers: { Origin: origin, Cookie: cookie },
  });
  assert.equal(authenticated.status, 200);
  assert.equal(authenticated.headers.get('access-control-allow-origin'), origin);

  const providerStats = await fetch(`${base}/api/providers`, {
    headers: { Origin: origin, Cookie: cookie },
  });
  assert.equal(providerStats.status, 200);
  const providerBody = await providerStats.json();
  assert.ok(providerBody.usage?.today, 'endpoint autenticado deve expor uso agregado');
  assert.ok(providerBody.usage?.month, 'endpoint autenticado deve expor total mensal');
  assert.ok(providerBody.usage?.budget, 'endpoint autenticado deve expor orçamento sanitizado');
  assert.ok(Array.isArray(providerBody.routing?.routes), 'endpoint deve expor ordem de escolha');
  const serializedProviders = JSON.stringify(providerBody).toLowerCase();
  assert.ok(!serializedProviders.includes('api_key'), 'métricas não devem conter nomes de chaves');
  assert.ok(!serializedProviders.includes('authorization'), 'métricas não devem conter credenciais');
  assert.ok(!serializedProviders.includes('messages'), 'métricas não devem conter mensagens');

  const page = await fetch(`${base}/`);
  assert.equal(page.status, 200);
  assert.equal(page.headers.get('x-frame-options'), 'DENY');
  assert.match(page.headers.get('content-security-policy') || '', /default-src 'self'/);

  const oversized = await fetch(`${base}/api/settings`, {
    method: 'POST',
    headers: { Origin: origin, Cookie: cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ value: 'x'.repeat(300 * 1024) }),
  });
  assert.equal(oversized.status, 413);

  const missingRoute = await fetch(`${base}/api/inexistente`, { headers: { Cookie: cookie } });
  assert.equal(missingRoute.status, 404);

  assert.equal(await wsStatus({ Origin: origin }), 401, 'WebSocket sem sessão deve ser bloqueado');
  assert.equal(await wsStatus({ Origin: 'https://site-malicioso.example', Cookie: cookie }), 403, 'origem WebSocket inválida deve ser bloqueada');
  assert.equal(await wsStatus({ Origin: origin, Cookie: cookie }), 101, 'WebSocket autenticado deve conectar');

  console.log('Sprint 0 server security OK');
} finally {
  await stopServer();
}
