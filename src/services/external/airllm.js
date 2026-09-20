/**
 * AirLLM Provider — modelos gigantes (70B+) em pouca VRAM, 100% offline.
 *
 * Repo: https://github.com/lyogavin/airllm
 * O AirLLM faz streaming layer-wise dos pesos: roda 70B+ sem quantização em
 * ~4GB de VRAM (ou CPU). A ponte local (`src/media/airllm/airllm_bridge.py`)
 * expõe um endpoint OpenAI-compatível que o Samuel consome como qualquer provider.
 *
 * Como é pesado no hardware do Samuel, entra no FIM das chains de reasoning —
 * é o último recurso quando nuvem E Ollama normal falharam.
 *
 * ENV:
 *   AIRLLM_ENABLED=true              ativa o provider
 *   AIRLLM_URL=http://127.0.0.1:7020/v1
 *   AIRLLM_API_KEY=                  (opcional, ponte ignora por padrão)
 *   AIRLLM_MODEL=Qwen/Qwen3-32B
 */

import { spawn } from 'child_process';
import { existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const BRIDGE_SCRIPT = join(__dirname, 'airllm', 'airllm_bridge.py');

export function getAirllmConfig(env = process.env) {
  const enabled = String(env.AIRLLM_ENABLED || '').trim().toLowerCase() === 'true';
  let url = String(env.AIRLLM_URL || 'http://127.0.0.1:7020/v1').trim().replace(/\/+$/, '');
  if (!/\/v1$/.test(url)) url = `${url}/v1`;
  return {
    enabled,
    url,
    apiKey: String(env.AIRLLM_API_KEY || '').trim(),
    model: String(env.AIRLLM_MODEL || 'Qwen/Qwen3-32B').trim(),
    timeoutMs: Math.max(30_000, Number(env.AIRLLM_TIMEOUT_MS) || 900_000), // 15min: 70B em CPU é lento
    healthTimeoutMs: Math.max(2_000, Number(env.AIRLLM_HEALTH_TIMEOUT_MS) || 3_000),
    port: Number(env.AIRLLM_PORT) || 7020,
  };
}

export function isAirllmConfigured(env = process.env) {
  const config = getAirllmConfig(env);
  return config.enabled && Boolean(config.url);
}

/** Faz spawn da ponte Python se ela ainda não estiver respondendo. */
export async function ensureAirllmBridge(config = getAirllmConfig()) {
  if (await airllmHealthy(config)) return true;
  if (!existsSync(BRIDGE_SCRIPT)) return false;
  try {
    const child = spawn('py', [BRIDGE_SCRIPT, '--port', String(config.port), '--model', config.model], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    child.unref();
    // dá um tempo para o servidor subir (modelo carrega só na 1ª request)
    await new Promise(resolve => setTimeout(resolve, 1500));
    return await airllmHealthy(config);
  } catch {
    return false;
  }
}

export async function airllmHealthy(config = getAirllmConfig()) {
  try {
    const response = await fetch(`${config.url.replace(/\/v1$/, '')}/health`, {
      signal: AbortSignal.timeout(config.healthTimeoutMs),
    });
    return response.ok;
  } catch {
    return false;
  }
}

async function callAirllm({ messages, maxTokens = 512, temperature = 0.7, timeoutMs, signal }) {
  const config = getAirllmConfig();
  if (!config.enabled) {
    const err = new Error('AirLLM não está ativado (AIRLLM_ENABLED=true).');
    err.code = 'disabled';
    throw err;
  }

  const body = {
    model: config.model,
    messages,
    max_tokens: Math.min(maxTokens, 2048), // AirLLM em CPU: geração longa é inviável
    temperature,
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('timeout')), config.timeoutMs);
  const finalSignal = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;

  try {
    const response = await fetch(`${config.url}/chat/completions`, {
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
      const e = new Error(`AirLLM HTTP ${response.status}: ${detail.slice(0, 200)}`);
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

export const airllmProvider = {
  name: 'airllm',
  tier: 'local',
  available: () => isAirllmConfigured(),
  call: (args) => callAirllm(args),
};

export default { airllmProvider, callAirllm, isAirllmConfigured, getAirllmConfig, ensureAirllmBridge };
