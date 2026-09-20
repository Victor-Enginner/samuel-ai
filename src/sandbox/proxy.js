/**
 * Proxy de saída com LISTA DE PERMITIDOS (allowlist) para o sandbox.
 *
 * O agente roda com HTTP_PROXY/HTTPS_PROXY apontando para cá; só domínios permitidos passam.
 * Bloqueia também destinos PRIVADOS (loopback, 10.x, 192.168.x…) mesmo que o domínio esteja permitido:
 * é a defesa contra SSRF/DNS-rebinding (um domínio "permitido" que resolve para 127.0.0.1 não vira porta
 * de entrada para serviços locais do seu PC). Exceção explícita: `allowLocalPorts` (ex.: Ollama 11434).
 *
 * LIMITE HONESTO: isto é enforcement COOPERATIVO — só vale para clientes que respeitam o proxy
 * (npm, git, pip, axios, requests; Node 24 com NODE_USE_ENV_PROXY=1). Um programa que ignore o proxy
 * abre conexão direta. Enforcement obrigatório exige regra de firewall por usuário (Fase 2, docs/SANDBOX.md).
 *
 * Só escuta em 127.0.0.1 (porta efêmera). Sem dependências externas.
 */
import http from 'node:http';
import net from 'node:net';
import dns from 'node:dns/promises';

/** IPv4/IPv6 que nunca devem ser alcançados via proxy (a menos que liberado por porta local). */
export function isPrivateAddress(ip) {
  if (!ip) return true;
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return (
      a === 0 || a === 10 || a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) || // CGNAT
      a >= 224 // multicast/reservado
    );
  }
  if (net.isIPv6(ip)) {
    const v = ip.toLowerCase();
    if (v === '::1' || v === '::') return true;
    if (v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe8') || v.startsWith('fe9') || v.startsWith('fea') || v.startsWith('feb')) return true;
    const mapped = v.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/); // IPv4 mapeado
    if (mapped) return isPrivateAddress(mapped[1]);
    return false;
  }
  return true; // não é IP válido: trata como perigoso
}

/** "example.com" casa o domínio e subdomínios; "*.example.com" casa só subdomínios. */
export function hostAllowed(host, allowHosts) {
  const h = String(host || '').toLowerCase().replace(/\.$/, '');
  if (!h) return false;
  for (const raw of allowHosts) {
    const entry = String(raw || '').toLowerCase().trim();
    if (!entry) continue;
    if (entry.startsWith('*.')) {
      if (h.endsWith(entry.slice(1))) return true;
    } else if (h === entry || h.endsWith('.' + entry)) {
      return true;
    }
  }
  return false;
}

/**
 * @param {{ allowHosts: string[], allowLocalPorts?: number[], allowPorts?: number[], onEvent?: (e:object)=>void }} opts
 */
export function createAllowlistProxy({ allowHosts = [], allowLocalPorts = [], allowPorts = [443, 80], onEvent = () => {} } = {}) {
  const stats = { allowed: 0, blocked: [] };
  const sockets = new Set();

  function block(host, port, reason) {
    const ev = { host, port, reason, t: Date.now() };
    if (stats.blocked.length < 200) stats.blocked.push(ev);
    onEvent({ type: 'blocked', ...ev });
  }

  /** Decide se pode conectar; devolve { ip } ou { deny: motivo }. Resolve DNS UMA vez e usa o IP (anti-rebinding). */
  async function authorize(host, port) {
    const portOk = allowPorts.includes(port) || allowLocalPorts.includes(port);
    if (!portOk) return { deny: `porta ${port} não permitida` };
    if (!hostAllowed(host, allowHosts)) return { deny: 'domínio fora da lista' };
    let ip;
    try {
      ip = net.isIP(host) ? host : (await dns.lookup(host, { all: false, verbatim: true })).address;
    } catch {
      return { deny: 'DNS falhou' };
    }
    if (isPrivateAddress(ip) && !allowLocalPorts.includes(port)) return { deny: 'destino privado/loopback' };
    return { ip };
  }

  const server = http.createServer(async (req, res) => {
    // Requisição HTTP comum via proxy (URL absoluta). HTTPS chega por CONNECT (abaixo).
    let url;
    try {
      url = new URL(req.url);
    } catch {
      res.writeHead(400).end('bad request');
      return;
    }
    const port = Number(url.port) || 80;
    const auth = await authorize(url.hostname, port);
    if (auth.deny) {
      block(url.hostname, port, auth.deny);
      res.writeHead(403, { 'content-type': 'text/plain' }).end(`sandbox: ${auth.deny}`);
      return;
    }
    stats.allowed++;
    const headers = { ...req.headers };
    delete headers['proxy-connection'];
    const up = http.request({ host: auth.ip, port, method: req.method, path: url.pathname + url.search, headers, timeout: 30000 }, (r) => {
      res.writeHead(r.statusCode || 502, r.headers);
      r.pipe(res);
    });
    up.on('error', () => res.headersSent ? res.end() : res.writeHead(502).end('bad gateway'));
    up.on('timeout', () => up.destroy());
    req.pipe(up);
  });

  server.on('connect', async (req, clientSocket, head) => {
    const [host, portStr] = String(req.url || '').split(':');
    const port = Number(portStr) || 443;
    clientSocket.on('error', () => {});
    const auth = await authorize(host, port);
    if (auth.deny) {
      block(host, port, auth.deny);
      clientSocket.end('HTTP/1.1 403 Forbidden\r\nContent-Type: text/plain\r\nConnection: close\r\n\r\nsandbox: ' + auth.deny);
      return;
    }
    stats.allowed++;
    const upstream = net.connect({ host: auth.ip, port, timeout: 30000 }, () => {
      clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head?.length) upstream.write(head);
      upstream.pipe(clientSocket);
      clientSocket.pipe(upstream);
    });
    sockets.add(upstream);
    sockets.add(clientSocket);
    const drop = () => {
      upstream.destroy();
      clientSocket.destroy();
      sockets.delete(upstream);
      sockets.delete(clientSocket);
    };
    upstream.on('error', drop);
    upstream.on('timeout', drop);
    upstream.on('close', drop);
    clientSocket.on('close', drop);
  });

  return {
    stats,
    /** Sobe em 127.0.0.1:porta-efêmera. */
    start() {
      return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', () => resolve({ port: server.address().port }));
      });
    },
    stop() {
      return new Promise((resolve) => {
        for (const s of sockets) s.destroy();
        server.close(() => resolve());
        server.closeAllConnections?.();
      });
    },
  };
}
