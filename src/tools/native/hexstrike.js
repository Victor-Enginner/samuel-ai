/**
 * Tool: hexstrike
 * Bridge para o HexStrike AI (https://github.com/0x4m4/hexstrike-ai) — servidor
 * local de 150+ ferramentas de segurança ofensiva/defensiva (nmap, nuclei,
 * gobuster, sqlmap, metasploit, trivy, etc.) expostas via REST na porta 8888.
 *
 * Contrato real (verificado no hexstrike_mcp.py oficial, branch master):
 *   GET  /health                                  → status + contagem de tools
 *   POST /api/command   {command, use_cache}      → comando genérico no servidor
 *   POST /api/tools/nmap     {target, scan_type, ports, additional_args}
 *   POST /api/tools/nuclei   {target, severity, tags, template, additional_args}
 *   POST /api/tools/gobuster {url, mode, wordlist, additional_args}
 *   POST /api/tools/nikto    {target, additional_args}
 *   POST /api/tools/trivy    {scan_type, target, output_format, severity, ...}
 *   POST /api/tools/sqlmap   {url, data, additional_args}
 *
 * Segurança:
 *   - Só conversa com o servidor local (HEXSTRIKE_URL, default http://127.0.0.1:8888).
 *     Nunca aceita URL arbitrária → sem SSRF via parâmetro.
 *   - Classe de risco: sensitive (scans ativos) → passa pelo approvalGate.
 *   - Uso legítimo: auditar ALVOS PRÓPRIOS ou autorizados por escrito.
 */

const HEXSTRIKE_URL = (process.env.HEXSTRIKE_URL || 'http://127.0.0.1:8888').replace(/\/+$/, '');
const DEFAULT_TIMEOUT = parseInt(process.env.HEXSTRIKE_TIMEOUT_MS || '180000', 10); // scans demoram

const ACTIONS = ['health', 'command', 'nmap', 'nuclei', 'gobuster', 'nikto', 'trivy', 'sqlmap'];

/** Valida que o alvo parece um host/CIDR/URL e não contém metacaracteres de shell. */
function validateTarget(t) {
  if (!t || typeof t !== 'string') return 'alvo obrigatório (ex: 192.168.1.10, meusite.local, https://app.local)';
  if (t.length > 200) return 'alvo muito longo';
  if (/[;&|`$><\\\n\r]/.test(t)) return 'alvo contém caracteres inválidos';
  return null;
}

async function hexstrikeFetch(path, { method = 'GET', body = null, timeoutMs = DEFAULT_TIMEOUT } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${HEXSTRIKE_URL}${path}`, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    const text = await res.text();
    let json;
    try { json = JSON.parse(text); } catch { json = { raw: text.slice(0, 4000) }; }
    if (!res.ok) {
      return { ok: false, status: res.status, error: json.error || json.raw || `HTTP ${res.status}` };
    }
    return { ok: true, data: json };
  } catch (err) {
    if (err.name === 'AbortError') {
      return { ok: false, error: `timeout após ${timeoutMs / 1000}s (scans longos: aumente HEXSTRIKE_TIMEOUT_MS)` };
    }
    return { ok: false, error: `HexStrike indisponível em ${HEXSTRIKE_URL} — suba o servidor (python3 hexstrike_server.py) e tente de novo (${err.message?.slice(0, 80)})` };
  } finally {
    clearTimeout(timer);
  }
}

/** Achatamento defensivo: respostas do HexStrike podem vir enormes. */
function summarize(data, maxLen = 4000) {
  const s = typeof data === 'string' ? data : JSON.stringify(data);
  if (!s) return '(sem saída)';
  return s.length > maxLen ? s.slice(0, maxLen) + `\n… [truncado, ${s.length} chars totais]` : s;
}

export const hexstrikeTool = {
  name: 'hexstrike',
  description:
    'Ponte com o HexStrike AI local (porta 8888): health das 150+ ferramentas de segurança, execução de comando no servidor e scans estruturados (nmap, nuclei, gobuster, nikto, trivy, sqlmap). Use SOMENTE em alvos próprios ou com autorização explícita.',
  parameters: {
    type: 'object',
    properties: {
      action: { type: 'string', enum: ACTIONS, description: 'Ação: health | command | nmap | nuclei | gobuster | nikto | trivy | sqlmap' },
      target: { type: 'string', description: 'Alvo (IP, host, CIDR ou URL) — deve ser seu ou autorizado' },
      command: { type: 'string', description: '(action=command) comando para o servidor HexStrike executar' },
      scan_type: { type: 'string', description: '(nmap) flags de scan, ex: -sV, -sC' },
      ports: { type: 'string', description: '(nmap) portas, ex: 80,443 ou 1-65535' },
      severity: { type: 'string', description: '(nuclei/trivy) filtro de severidade, ex: critical,high' },
      url: { type: 'string', description: '(gobuster/sqlmap) URL alvo' },
      additional_args: { type: 'string', description: 'Argumentos extras da ferramenta' },
    },
    required: ['action'],
  },

  async execute(args = {}) {
    const action = String(args.action || '').toLowerCase();

    if (action === 'health') {
      const r = await hexstrikeFetch('/health', { timeoutMs: 10000 });
      if (!r.ok) return { success: false, error: r.error };
      const d = r.data || {};
      return {
        success: true,
        server: HEXSTRIKE_URL,
        status: d.status || 'ok',
        tools: d.tools_available ?? d.total_tools ?? 'n/d',
        nota: 'Use apenas em alvos autorizados.',
      };
    }

    if (action === 'command') {
      const cmd = String(args.command || '').trim();
      if (!cmd) return { success: false, error: 'command é obrigatório para action=command' };
      if (cmd.length > 500) return { success: false, error: 'comando muito longo (máx 500 chars)' };
      // Bloqueio básico de comandos destrutivos disparados via bridge
      if (/\b(rm\s+-rf|mkfs|dd\s+if=|shutdown|format\s|del\s+\/[sq])/i.test(cmd)) {
        return { success: false, error: 'comando destrutivo bloqueado pela bridge' };
      }
      const r = await hexstrikeFetch('/api/command', { method: 'POST', body: { command: cmd, use_cache: true } });
      if (!r.ok) return { success: false, error: r.error };
      return { success: true, output: summarize(r.data) };
    }

    // ── Scans estruturados ──────────────────────────────────────────────────
    const targetErr = validateTarget(args.target || args.url);
    if (targetErr) return { success: false, error: targetErr };

    const extra = String(args.additional_args || '').slice(0, 300);
    if (/[;&|`$><]/.test(extra)) {
      return { success: false, error: 'additional_args contém metacaracteres de shell — não permitido' };
    }

    switch (action) {
      case 'nmap': {
        const r = await hexstrikeFetch('/api/tools/nmap', {
          method: 'POST',
          body: {
            target: args.target,
            scan_type: String(args.scan_type || '-sV').slice(0, 40),
            ports: String(args.ports || '').slice(0, 60),
            additional_args: extra,
            use_recovery: true,
          },
        });
        if (!r.ok) return { success: false, error: r.error };
        return { success: true, tool: 'nmap', target: args.target, result: summarize(r.data, 6000) };
      }
      case 'nuclei': {
        const r = await hexstrikeFetch('/api/tools/nuclei', {
          method: 'POST',
          body: {
            target: args.target,
            severity: String(args.severity || '').slice(0, 30),
            tags: '',
            template: '',
            additional_args: extra,
          },
        });
        if (!r.ok) return { success: false, error: r.error };
        return { success: true, tool: 'nuclei', target: args.target, result: summarize(r.data, 6000) };
      }
      case 'gobuster': {
        const r = await hexstrikeFetch('/api/tools/gobuster', {
          method: 'POST',
          body: {
            url: args.url || args.target,
            mode: 'dir',
            wordlist: '/usr/share/wordlists/dirb/common.txt',
            additional_args: extra,
          },
        });
        if (!r.ok) return { success: false, error: r.error };
        return { success: true, tool: 'gobuster', url: args.url || args.target, result: summarize(r.data, 6000) };
      }
      case 'nikto': {
        const r = await hexstrikeFetch('/api/tools/nikto', {
          method: 'POST',
          body: { target: args.target, additional_args: extra },
        });
        if (!r.ok) return { success: false, error: r.error };
        return { success: true, tool: 'nikto', target: args.target, result: summarize(r.data, 6000) };
      }
      case 'trivy': {
        const r = await hexstrikeFetch('/api/tools/trivy', {
          method: 'POST',
          body: {
            scan_type: 'fs',
            target: args.target,
            output_format: 'json',
            severity: String(args.severity || 'HIGH,CRITICAL').slice(0, 30),
            output_file: '',
            additional_args: extra,
          },
        });
        if (!r.ok) return { success: false, error: r.error };
        return { success: true, tool: 'trivy', target: args.target, result: summarize(r.data, 6000) };
      }
      case 'sqlmap': {
        const url = args.url || args.target;
        if (!/^https?:\/\//i.test(url)) return { success: false, error: 'sqlmap exige URL completa (http/https)' };
        const r = await hexstrikeFetch('/api/tools/sqlmap', {
          method: 'POST',
          body: { url, data: '', additional_args: extra || '--batch --level=1' },
        });
        if (!r.ok) return { success: false, error: r.error };
        return { success: true, tool: 'sqlmap', url, result: summarize(r.data, 6000) };
      }
      default:
        return { success: false, error: `action inválida '${action}'. Use: ${ACTIONS.join(', ')}` };
    }
  },
};

export default hexstrikeTool;
