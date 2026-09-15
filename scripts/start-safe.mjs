/**
 * Boot seguro do Samuel.
 * Checa portas antes de iniciar para evitar stack trace cru de EADDRINUSE.
 */

import net from 'net';
import { spawn, execFile } from 'child_process';
import { promisify } from 'util';
import { loadEnv } from '../src/utils/env.js';
import { createSecurityContext } from '../src/security/httpSecurity.js';

const execFileAsync = promisify(execFile);
loadEnv();
const HTTP_PORT = Number(process.env.PORT) || 5070;
const HTTPS_PORT = Number(process.env.HTTPS_PORT) || 5443;
const security = createSecurityContext(process.env, { httpPort: HTTP_PORT, httpsPort: HTTPS_PORT });

function canBind(port, host) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', (err) => resolve({ free: false, error: err }));
    server.once('listening', () => {
      server.close(() => resolve({ free: true }));
    });
    server.listen(port, host);
  });
}

async function findPortOwner(port) {
  if (process.platform !== 'win32') return null;
  try {
    const { stdout } = await execFileAsync('netstat', ['-ano', '-p', 'tcp']);
    const lines = stdout.split(/\r?\n/).filter(line => line.includes(`:${port}`) && /LISTENING/i.test(line));
    const match = lines[0]?.trim().split(/\s+/);
    const pid = match?.[match.length - 1];
    if (!pid) return null;

    try {
      const { stdout: task } = await execFileAsync('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH']);
      const name = task.split(',')[0]?.replace(/^"|"$/g, '') || 'processo desconhecido';
      return { pid, name };
    } catch {
      return { pid, name: 'processo desconhecido' };
    }
  } catch {
    return null;
  }
}

async function assertPortFree(port, label) {
  const owner = await findPortOwner(port);
  if (owner) {
    console.log('');
    console.log(`[Samuel boot] Porta ${port} (${label}) ocupada.`);
    console.log(`[Samuel boot] Processo usando a porta: ${owner.name} (PID ${owner.pid}).`);
    console.log(`[Samuel boot] Se for uma instancia antiga do Samuel, encerre com: Stop-Process -Id ${owner.pid} -Force`);
    console.log('[Samuel boot] Nada foi iniciado para evitar conflito.');
    return false;
  }

  const check = await canBind(port, security.bindHost);
  if (check.free) return true;

  console.log('');
  console.log(`[Samuel boot] Porta ${port} (${label}) ocupada.`);
  console.log('[Samuel boot] Nao consegui identificar o processo dono da porta.');
  console.log('[Samuel boot] Nada foi iniciado para evitar conflito.');
  return false;
}

const okHttp = await assertPortFree(HTTP_PORT, 'HTTP');
const okHttps = await assertPortFree(HTTPS_PORT, 'HTTPS');

if (!okHttp || !okHttps) {
  process.exit(1);
}

console.log(`[Samuel boot] Portas livres em ${security.bindHost}: HTTP ${HTTP_PORT}, HTTPS ${HTTPS_PORT}. Iniciando servidor...`);

const child = spawn(process.execPath, ['src/server.js'], {
  stdio: 'inherit',
  env: process.env,
  shell: false,
});

child.on('exit', code => process.exit(code ?? 0));
child.on('error', err => {
  console.error(`[Samuel boot] Falha ao iniciar: ${err.message}`);
  process.exit(1);
});
