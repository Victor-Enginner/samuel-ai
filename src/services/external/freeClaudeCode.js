/**
 * Free Claude Code Integration — https://github.com/Alishahryar1/free-claude-code
 *
 * O FCC agrega 53+ provedores ToS-friendly (1.3B+ tokens/mês) atrás de um proxy
 * local com Admin UI, e serve CLIs de código (claude/codex/opencode/aider…).
 * O Samuel aproveita ele de DUAS formas:
 *
 *   1. Provider LLM: se o proxy FCC estiver rodando, seu /v1 OpenAI-compatível
 *      entra nas chains como mais uma camada de fallback free.
 *   2. Tool `fcc_codigo`: dispara um agente de código (claude/codex/opencode)
 *      já autenticado com os modelos free do FCC, em modo headless, dentro de
 *      uma pasta de projeto — o "Frankenstein" de agente de código do Samuel.
 *
 * ENV:
 *   FCC_ENABLED=true
 *   FCC_BASE_URL=http://127.0.0.1:8317          (API do proxy FCC)
 *   FCC_API_KEY=                                 (bearer do proxy, se Proxy Auth ativado)
 *   FCC_CHAT_MODEL=nvidia_nim/nvidia/nemotron-3-super-120b-a12b
 *   FCC_AGENT_BIN=fcc-claude                     (launcher do agente no PATH)
 *   FCC_TIMEOUT_MS=120000
 */

import { exec } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);

export function getFccConfig(env = process.env) {
  const enabled = String(env.FCC_ENABLED || '').trim().toLowerCase() === 'true';
  let baseUrl = String(env.FCC_BASE_URL || 'http://127.0.0.1:8317').trim().replace(/\/+$/, '');
  if (!/\/v1$/.test(baseUrl)) baseUrl = `${baseUrl}/v1`;
  return {
    enabled,
    baseUrl,
    apiKey: String(env.FCC_API_KEY || '').trim(),
    chatModel: String(env.FCC_CHAT_MODEL || 'nvidia_nim/nvidia/nemotron-3-super-120b-a12b').trim(),
    agentBin: String(env.FCC_AGENT_BIN || 'fcc-claude').trim(),
    timeoutMs: Math.max(10_000, Number(env.FCC_TIMEOUT_MS) || 120_000),
    healthTimeoutMs: Math.max(2_000, Number(env.FCC_HEALTH_TIMEOUT_MS) || 3_000),
  };
}

export function isFccConfigured(env = process.env) {
  return getFccConfig(env).enabled;
}

/** Verifica se o proxy FCC está de pé (GET /v1/models). */
export async function fccHealthy(config = getFccConfig()) {
  try {
    const response = await fetch(`${config.baseUrl}/models`, {
      headers: config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {},
      signal: AbortSignal.timeout(config.healthTimeoutMs),
    });
    return response.ok;
  } catch {
    return false;
  }
}

async function callFcc({ messages, tools = [], maxTokens = 4096, temperature = 0.7, timeoutMs, signal }) {
  const config = getFccConfig();
  if (!config.enabled) {
    const err = new Error('Free Claude Code não está ativado (FCC_ENABLED=true).');
    err.code = 'disabled';
    throw err;
  }

  const body = { model: config.chatModel, messages, max_tokens: maxTokens, temperature };
  if (tools.length > 0) {
    body.tools = tools.map(t => ({
      type: 'function',
      function: {
        name: t.name,
        description: t.description || '',
        parameters: t.parameters || { type: 'object', properties: {} },
      },
    }));
    body.tool_choice = 'auto';
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('timeout')), timeoutMs || config.timeoutMs);
  const finalSignal = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;

  try {
    const response = await fetch(`${config.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}),
      },
      body: JSON.stringify(body),
      signal: finalSignal,
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      const e = new Error(`FCC HTTP ${response.status}: ${detail.slice(0, 200)}`);
      e.status = response.status;
      throw e;
    }

    const data = await response.json();
    const message = data.choices?.[0]?.message || { role: 'assistant', content: '' };
    message._usage = data.usage || null;
    return message;
  } finally {
    clearTimeout(timer);
  }
}

export const fccProvider = {
  name: 'fcc',
  tier: 'auto',
  available: () => isFccConfigured(),
  call: (args) => callFcc(args),
};

export const fccFastProvider = {
  name: 'fcc_fast',
  tier: 'fast',
  available: () => isFccConfigured(),
  call: (args) => callFcc({ ...args, maxTokens: Math.min(args?.maxTokens || 2048, 2048) }),
};

export default { fccProvider, fccFastProvider, callFcc, isFccConfigured, getFccConfig, fccHealthy };
