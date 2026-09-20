/**
 * envCheck — valida variáveis críticas do .env no boot e avisa sobre formatos
 * estranhos (ex.: OLLAMA_BASE_URL com /api/tags), evitando falhas silenciosas.
 * Não aborta o servidor — apenas registra avisos claros no log.
 */

import { logger } from '../monitor/logger.js';
import { readFileSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ENV_FILE  = join(__dirname, '..', '..', '.env');

// Detecta chaves duplicadas no .env (causam comportamento confuso — vence a 1ª, não a última)
function _findDuplicateKeys() {
  if (!existsSync(ENV_FILE)) return [];
  const seen = {}, dups = new Set();
  for (const line of readFileSync(ENV_FILE, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=/);
    if (!m) continue;
    if (seen[m[1]]) dups.add(m[1]);
    seen[m[1]] = true;
  }
  return [...dups];
}

export function validateEnv() {
  const warnings = [];
  const w = (m) => warnings.push(m);

  // Chaves duplicadas
  for (const k of _findDuplicateKeys())
    w(`Chave "${k}" aparece mais de uma vez no .env — só a primeira vale. Remova a duplicata.`);

  // OLLAMA_BASE_URL: deve ser origem (http://host:porta) ou .../v1 — NUNCA /api/...
  const ob = process.env.OLLAMA_BASE_URL;
  if (ob) {
    try {
      const u = new URL(ob);
      if (/\/api(\/|$)/.test(u.pathname))
        w(`OLLAMA_BASE_URL tem caminho "${u.pathname}" — deve ser só "http://host:porta" ou ".../v1". (Corrigido automaticamente em runtime, mas ajuste o .env.)`);
    } catch {
      w(`OLLAMA_BASE_URL não é uma URL válida: "${ob}"`);
    }
  }

  // URLs que precisam ser válidas
  for (const k of ['GEMINI_BASE_URL', 'ODYSSEUS_URL', 'AGNES_BASE_URL']) {
    const v = process.env[k];
    if (v) { try { new URL(v); } catch { w(`${k} não é uma URL válida: "${v}"`); } }
  }

  // Portas numéricas
  for (const k of [
    'PORT', 'HTTPS_PORT', 'SAMUEL_JSON_BODY_LIMIT_KB', 'SAMUEL_UPLOAD_LIMIT_MB', 'SAMUEL_WS_MAX_PAYLOAD_KB',
    'AGNES_TIMEOUT_MS', 'AGNES_DIAGNOSTIC_TIMEOUT_MS',
    'AGNES_VIDEO_POLL_INTERVAL_MS', 'AGNES_VIDEO_POLL_TIMEOUT_MS',
    'LLM_TOTAL_DEADLINE_MS', 'LLM_PROVIDER_TIMEOUT_MS',
    'LLM_LOCAL_DEADLINE_MS', 'LLM_LOCAL_PROVIDER_TIMEOUT_MS',
    'LLM_DAILY_BUDGET_USD', 'LLM_MONTHLY_BUDGET_USD',
  ]) {
    if (process.env[k] && Number.isNaN(Number(process.env[k])))
      w(`${k} não é um número: "${process.env[k]}"`);
  }

  // Booleanos
  if (process.env.OLLAMA_FIRST && !/^(true|false)$/i.test(process.env.OLLAMA_FIRST.trim()))
    w(`OLLAMA_FIRST deve ser "true" ou "false": "${process.env.OLLAMA_FIRST}"`);

  if (process.env.ROUTING_MODE && !/^(cloud|local|hybrid)$/i.test(process.env.ROUTING_MODE.trim()))
    w(`ROUTING_MODE deve ser "cloud", "local" ou "hybrid": "${process.env.ROUTING_MODE}"`);

  if (process.env.FORCE_OFFLINE && !/^(true|false)$/i.test(process.env.FORCE_OFFLINE.trim()))
    w(`FORCE_OFFLINE deve ser "true" ou "false": "${process.env.FORCE_OFFLINE}"`);

  for (const k of ['LLM_DAILY_BUDGET_USD', 'LLM_MONTHLY_BUDGET_USD']) {
    if (Number(process.env[k] || 0) < 0) w(`${k} não pode ser negativo.`);
  }

  if (process.env.LLM_PROVIDER_RATES_USD_JSON) {
    try {
      const rates = JSON.parse(process.env.LLM_PROVIDER_RATES_USD_JSON);
      if (!rates || typeof rates !== 'object' || Array.isArray(rates)) throw new Error('objeto esperado');
      for (const [name, value] of Object.entries(rates)) {
        const input = typeof value === 'number' ? value : value?.input;
        const output = typeof value === 'number' ? value : value?.output;
        if (!Number.isFinite(Number(input)) || Number(input) < 0 || !Number.isFinite(Number(output)) || Number(output) < 0) {
          w(`Tarifa inválida para "${name}" em LLM_PROVIDER_RATES_USD_JSON.`);
        }
      }
    } catch {
      w('LLM_PROVIDER_RATES_USD_JSON deve conter um objeto JSON válido com tarifas não negativas.');
    }
  }

  if (process.env.SAMUEL_ALLOW_LAN && !/^(true|false)$/i.test(process.env.SAMUEL_ALLOW_LAN.trim()))
    w(`SAMUEL_ALLOW_LAN deve ser "true" ou "false": "${process.env.SAMUEL_ALLOW_LAN}"`);

  if (process.env.AGNES_ENABLED && !/^(true|false)$/i.test(process.env.AGNES_ENABLED.trim()))
    w(`AGNES_ENABLED deve ser "true" ou "false": "${process.env.AGNES_ENABLED}"`);

  if (process.env.AGNES_SMOKE_TESTS_ENABLED && !/^(true|false)$/i.test(process.env.AGNES_SMOKE_TESTS_ENABLED.trim()))
    w(`AGNES_SMOKE_TESTS_ENABLED deve ser "true" ou "false": "${process.env.AGNES_SMOKE_TESTS_ENABLED}"`);

  if (/^true$/i.test(process.env.AGNES_ENABLED || '') && !process.env.AGNES_API_KEY)
    w('AGNES_ENABLED=true, mas AGNES_API_KEY está vazia. Imagem usará o fallback e vídeo não poderá ser criado.');

  // ── Integrações Frankenstein (airllm / FCC / FreeLLMAPI) ─────────────────
  if (process.env.AIRLLM_ENABLED && !/^(true|false)$/i.test(process.env.AIRLLM_ENABLED.trim()))
    w('AIRLLM_ENABLED deve ser "true" ou "false".');
  if (/^true$/i.test(process.env.AIRLLM_ENABLED || '')) {
    try { new URL(process.env.AIRLLM_URL || 'http://127.0.0.1:7020/v1'); }
    catch { w('AIRLLM_URL não é uma URL válida.'); }
    if (Number(process.env.AIRLLM_TIMEOUT_MS) < 30000)
      w('AIRLLM_TIMEOUT_MS muito baixo — modelos 70B em CPU levam minutos. Use >= 300000.');
  }

  if (process.env.FCC_ENABLED && !/^(true|false)$/i.test(process.env.FCC_ENABLED.trim()))
    w('FCC_ENABLED deve ser "true" ou "false".');
  if (/^true$/i.test(process.env.FCC_ENABLED || '')) {
    try { new URL(process.env.FCC_BASE_URL || 'http://127.0.0.1:8317'); }
    catch { w('FCC_BASE_URL não é uma URL válida.'); }
  }

  if (process.env.FREELLMAPI_URL) {
    try {
      const u = new URL(process.env.FREELLMAPI_URL);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') w('FREELLMAPI_URL deve ser http(s).');
    } catch { w('FREELLMAPI_URL não é uma URL válida.'); }
  }

  if (process.env.SAMUEL_ALLOW_LAN === 'true') {
    const host = String(process.env.SAMUEL_BIND_HOST || '').trim();
    if (!host || ['127.0.0.1', 'localhost', '::1'].includes(host))
      w('SAMUEL_ALLOW_LAN=true, mas SAMUEL_BIND_HOST continua local. Use 0.0.0.0 ou o IP da máquina para liberar a rede.');
    if (!process.env.SAMUEL_LOCAL_AUTH_TOKEN)
      w('Acesso pela rede está ativo com código temporário. Defina SAMUEL_LOCAL_AUTH_TOKEN com um valor longo e aleatório para manter o código estável.');
    if (!process.env.SAMUEL_ALLOWED_ORIGINS)
      w('Acesso pela rede exige SAMUEL_ALLOWED_ORIGINS com a URL exata da interface (ex.: http://192.168.1.10:5070).');
  }

  if (process.env.SAMUEL_LOCAL_AUTH_TOKEN && process.env.SAMUEL_LOCAL_AUTH_TOKEN.trim().length < 24)
    w('SAMUEL_LOCAL_AUTH_TOKEN deve ter pelo menos 24 caracteres.');

  if (process.env.SAMUEL_ALLOWED_ORIGINS) {
    for (const origin of process.env.SAMUEL_ALLOWED_ORIGINS.split(',').map(v => v.trim()).filter(Boolean)) {
      try {
        const parsed = new URL(origin);
        if (parsed.origin !== origin.replace(/\/$/, '')) w(`Origem deve conter somente protocolo, host e porta: "${origin}"`);
      } catch { w(`Origem inválida em SAMUEL_ALLOWED_ORIGINS: "${origin}"`); }
    }
  }

  // Ao menos um caminho LLM disponível (cloud OU local)
  const hasCloud = process.env.LLM_API_KEY || process.env.OPENROUTER_API_KEY
                 || process.env.GEMINI_API_KEY || process.env.MISTRAL_API_KEY
                 || process.env.OPENAI_API_KEY || process.env.HF_API_KEY;
  if (!hasCloud)
    w('Nenhuma API key de cloud (Groq/OpenRouter/Gemini/Mistral). O Samuel só funcionará se o Ollama estiver online.');
  if (process.env.ROUTING_MODE === 'cloud' && !hasCloud)
    w('ROUTING_MODE=cloud, mas nenhum provider cloud tem chave. Configure uma API ou use ROUTING_MODE=local.');

  if (warnings.length) {
    logger.warn('envcheck', `${warnings.length} aviso(s) de configuração no .env:`);
    warnings.forEach(m => logger.warn('envcheck', `  • ${m}`));
  } else {
    logger.info('envcheck', 'Configuração do .env validada ✓');
  }
  return warnings;
}
