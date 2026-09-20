/**
 * LLM Router — Roteamento inteligente por complexidade + fallback automático
 *
 * ┌─────────────────────────────────────────────────────────────────────┐
 * │  ESTRATÉGIA: OpenRouter FREE como backbone principal                │
 * │  12 modelos free rotativos → ~240 RPM efetivos sem custo            │
 * │                                                                     │
 * │  Perfis de roteamento:                                              │
 * │    fast      → Qwen3-30B → Gemma3-27B → Llama4-Scout → Groq-8B     │
 * │    simple    → Groq-8B → Llama4-Scout → Qwen3-30B → Gemma3         │
 * │    tools     → Mistral-Small → DeepSeek-V3 → Llama3.3-70B → Gemini │
 * │    complex   → Gemini → DeepSeek-V3 → Qwen3-235B → Llama4-Mav     │
 * │    reasoning → DeepSeek-R1 → Qwen3-235B → Nemotron-253B           │
 * │    offline   → Odysseus → Ollama                                   │
 * └─────────────────────────────────────────────────────────────────────┘
 *
 * Recursos:
 *   - Circuit breaker por provider: cooldown 60s após 429, respeita Retry-After
 *   - Health tracking: taxa de sucesso por provider nas últimas 20 chamadas
 *   - Rotação automática entre providers do mesmo tier (evita 429)
 *   - Streaming nativo para todos os providers OpenRouter/Groq/Gemini
 */

import { sanitizeToolParameters } from './toolSchema.js';
import { logger } from '../monitor/logger.js';
import { settings } from '../memory/index.js';
import {
  classifyProviderError,
  cooldownForFailure,
  createAbortError,
  envInteger,
  isLocalProvider,
  RoutingDeadlineError,
  routingMode,
  runProviderChain,
} from './resilience.js';
import { createUsageLedger, estimateTokens, normalizeTokenUsage } from './telemetry.js';
import { 
  freellmapiProvider,
  freellmapiFastProvider,
  freellmapiComplexProvider,
  freellmapiToolsProvider 
} from '../services/external/freellmapi.js';
import { airllmProvider } from '../services/external/airllm.js';
import { fccProvider, fccFastProvider } from '../services/external/freeClaudeCode.js';

const _usageLedger = createUsageLedger();

function _requestSignal(signal, timeoutMs) {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  return signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;
}

// ─── Chamada OpenAI-compatible ────────────────────────────────────────────────

// ─── Esforço de raciocínio (modelos gpt-oss: Groq/OpenRouter) ─────────────────────────────────────────────
// Perfis PROFUNDOS (complex/reasoning) pensam mais; os demais ficam no padrão do modelo (latência e cota do plano grátis:
// no Groq free o teto é 8000 tokens/min, e "high" gasta ~2x tokens). Medido com a mesma pergunta técnica: low 5, medium 68,
// high 401 tokens de raciocínio (1,0s / 1,0s / 1,5s). Botões no .env: LLM_REASONING_EFFORT (global: low|medium|high|off)
// e LLM_REASONING_EFFORT_DEEP (só perfis profundos; padrão high). Só é enviado a modelos gpt-oss (outros rejeitariam o campo).
const _DEEP_PROFILES = new Set(['reasoning', 'complex']);
const _EFFORTS = new Set(['low', 'medium', 'high']);
export function _reasoningEffortFor(profileLabel) {
  const forced = String(process.env.LLM_REASONING_EFFORT || '').toLowerCase();
  if (forced === 'off') return undefined;
  if (_EFFORTS.has(forced)) return forced;
  if (!_DEEP_PROFILES.has(profileLabel)) return undefined;
  const deep = String(process.env.LLM_REASONING_EFFORT_DEEP || 'high').toLowerCase();
  return _EFFORTS.has(deep) ? deep : 'high';
}
export function _effortField(model, effort) {
  return effort && /gpt-oss/i.test(String(model)) ? { reasoning_effort: effort } : {};
}

async function callOpenAICompat({ baseUrl, apiKey, model, messages, tools = [], maxTokens = 4096, temperature = 0.7, extraHeaders = {}, timeoutMs = 45000, signal, reasoningEffort }) {
  const body = { model, messages, max_tokens: maxTokens, temperature, ..._effortField(model, reasoningEffort) };

  if (tools.length > 0) {
    body.tools = tools.map(t => ({
      type: 'function',
      function: {
        name:        t.name,
        description: t.description,
        parameters:  sanitizeToolParameters(t.parameters),
      },
    }));
    body.tool_choice = 'auto';
  }

  const response = await fetch(`${baseUrl}/chat/completions`, {
    method:  'POST',
    headers: {
      'Authorization':  `Bearer ${apiKey}`,
      'Content-Type':   'application/json',
      'HTTP-Referer':   'https://samuel-ai.local',
      'X-Title':        'Samuel AI',
      ...extraHeaders,
    },
    body:   JSON.stringify(body),
    signal: _requestSignal(signal, timeoutMs),
  });

  if (!response.ok) {
    const retryAfter = response.headers.get('retry-after') || response.headers.get('x-ratelimit-reset-requests');
    const err = await response.text();
    const e = new Error(`HTTP ${response.status}: ${err.slice(0, 200)}`);
    e.status = response.status;
    if (response.status === 429 && retryAfter) e.retryAfter = Number(retryAfter) * 1000;
    throw e;
  }

  const data = await response.json();
  const message = data.choices[0].message;
  message._usage = data.usage || null;
  return message;
}

// ─── Chamada NATIVA do Ollama (/api/chat) ─────────────────────────────────────
// Usa o endpoint nativo (não o /v1 OpenAI-compat) porque só ele aceita `options`,
// principalmente `num_ctx`. O default do Ollama é 2048 tokens — pequeno demais para
// o prompt do Samuel (25 ferramentas + persona + histórico facilmente passam disso),
// o que causava TRUNCAMENTO e saída degenerada ("@@@@", idioma errado).
// Também aplica repeat_penalty e piso de temperatura para evitar colapso em loop.
// ─── num_ctx adaptativo (Salto de latência local) ────────────────────────────
// O custo de prompt eval no CPU escala com num_ctx: contexto pequeno pagando
// KV-cache de 8192 é tempo jogado fora. Estimamos o tamanho real do prompt e
// escolhemos o menor bucket que cabe prompt + resposta + margem. Estimativa
// conservadora (chars/2.5 + overhead por tool) — NUNCA menor do que o necessário,
// pois truncamento causava saída degenerada ("@@@@").
export function _adaptiveNumCtx(messages = [], tools = [], maxTokens = 4096) {
  let chars = 0;
  for (const m of messages) {
    chars += typeof m.content === 'string' ? m.content.length : 400;
    if (m.tool_calls) chars += JSON.stringify(m.tool_calls).length;
  }
  const estTokens = Math.ceil(chars / 2.5) + tools.length * 60;
  const needed    = estTokens + Math.ceil(maxTokens * 1.1) + 512;
  for (const bucket of [2048, 4096, 8192, 16384]) {
    if (bucket >= needed) return bucket;
  }
  return 16384;
}

async function callOllamaNative({ model, messages, tools = [], maxTokens = 4096, temperature = 0.7, timeoutMs = 120000, numCtx = null, signal }) {
  if (numCtx == null) numCtx = _adaptiveNumCtx(messages, tools, maxTokens);
  const base = _ollamaNativeBase();
  const body = {
    model,
    messages,
    stream:     false,
    keep_alive: '10m',
    options: {
      num_ctx:        numCtx,
      temperature:    Math.max(temperature, 0.3), // piso evita colapso em temp baixa
      repeat_penalty: 1.15,
      num_predict:    maxTokens,
    },
  };

  if (tools.length > 0) {
    body.tools = tools.map(t => ({
      type: 'function',
      function: {
        name:        t.name,
        description: t.description,
        parameters:  sanitizeToolParameters(t.parameters),
      },
    }));
  }

  if (process.env.DEBUG_PROMPT === '1') {
    const { writeFileSync } = await import('fs');
    writeFileSync('debug_body.json', JSON.stringify(body, null, 2), 'utf8');
  }

  const response = await fetch(`${base}/api/chat`, {
    method:  'POST',
    headers: { 'Content-Type': 'application/json' },
    body:    JSON.stringify(body),
    signal:  _requestSignal(signal, timeoutMs),
  });

  if (!response.ok) {
    const err = await response.text();
    const e = new Error(`HTTP ${response.status}: ${err.slice(0, 200)}`);
    e.status = response.status;
    throw e;
  }

  const data = await response.json();
  const msg  = data.message || {};

  // Converte tool_calls nativos (arguments = objeto) → formato OpenAI (arguments = string)
  // O pipeline (execution.js) faz JSON.parse em function.arguments, então precisa ser string.
  let toolCalls = msg.tool_calls;
  if (Array.isArray(toolCalls) && toolCalls.length > 0) {
    toolCalls = toolCalls.map((tc, i) => ({
      id:   tc.id || `call_${i}`,
      type: 'function',
      function: {
        name:      tc.function?.name,
        arguments: typeof tc.function?.arguments === 'string'
          ? tc.function.arguments
          : JSON.stringify(tc.function?.arguments || {}),
      },
    }));
  }

  return {
    role: msg.role || 'assistant',
    content: msg.content || '',
    tool_calls: toolCalls,
    _usage: {
      prompt_eval_count: data.prompt_eval_count,
      eval_count: data.eval_count,
    },
  };
}

// ─── Helper OpenRouter provider ───────────────────────────────────────────────

function orProvider(name, model, tier) {
  return {
    name,
    tier,
    available: () => !!process.env.OPENROUTER_API_KEY,
    call: (args) => callOpenAICompat({
      baseUrl: 'https://openrouter.ai/api/v1',
      apiKey:  process.env.OPENROUTER_API_KEY,
      model,
      ...args,
    }),
  };
}

// ─── Definição dos providers ──────────────────────────────────────────────────

const ALL_PROVIDERS = {

  // ══════════════════════════════════════════════════════════════════════════
  // OPENROUTER FREE — backbone principal (20 RPM cada, ~0 custo)
  // ══════════════════════════════════════════════════════════════════════════

  // ── TIER: REASONING (raciocínio encadeado, análise profunda) ─────────────

  // DeepSeek R1 — melhor modelo de reasoning free do mercado, chain-of-thought nativo
  or_deepseek_r1: orProvider('or_deepseek_r1', 'deepseek/deepseek-r1:free', 'reasoning'),

  // Qwen3 235B A22B — MoE massivo Alibaba, modo thinking, 40K ctx
  or_qwen3_235b: orProvider('or_qwen3_235b', 'qwen/qwen3-235b-a22b:free', 'reasoning'),

  // NVIDIA Llama 3.1 Nemotron Ultra 253B — o maior modelo free disponível
  or_nemotron: orProvider('or_nemotron', 'nvidia/llama-3.1-nemotron-ultra-253b-v1:free', 'reasoning'),

  // DeepSeek R1T Chimera — híbrido R1+V3, reasoning + velocidade
  or_r1t_chimera: orProvider('or_r1t_chimera', 'tngtech/deepseek-r1t-chimera:free', 'reasoning'),

  // ── TIER: CAPABLE (geral + ferramentas complexas) ─────────────────────────

  // DeepSeek V3 0324 — melhor modelo geral free, excelente em tool-calling
  or_deepseek_v3: orProvider('or_deepseek_v3', 'deepseek/deepseek-chat-v3-0324:free', 'capable'),

  // Llama 4 Maverick — Meta's mais capaz, 1M ctx, multimodal
  or_llama4_maverick: orProvider('or_llama4_maverick', 'meta-llama/llama-4-maverick:free', 'capable'),

  // Llama 3.3 70B — referência em tool-calling, 128K ctx, muito confiável
  or_llama33_70b: orProvider('or_llama33_70b', 'meta-llama/llama-3.3-70b-instruct:free', 'capable'),

  // ── TIER: TOOLS (especializado em function-calling) ──────────────────────

  // Mistral Small 3.1 24B — MELHOR tool-calling free do mercado, 128K ctx
  or_mistral_small: orProvider('or_mistral_small', 'mistralai/mistral-small-3.1-24b-instruct:free', 'tools'),

  // Llama 3.1 Tulu 405B — ótimo em seguir instruções complexas e tools
  or_tulu_405b: orProvider('or_tulu_405b', 'allenai/llama-3.1-tulu-3-405b:free', 'tools'),

  // ── TIER: FAST (velocidade máxima para respostas rápidas) ─────────────────

  // Qwen3 30B — rápido, inteligente, modo thinking, excelente PT-BR
  or_qwen3_30b: orProvider('or_qwen3_30b', 'qwen/qwen3-30b-a3b:free', 'fast'),

  // Llama 4 Scout — Meta latest rápido, 10M ctx, multimodal
  or_llama4_scout: orProvider('or_llama4_scout', 'meta-llama/llama-4-scout:free', 'fast'),

  // Gemma 3 27B — Google, multilíngue excelente, ótimo PT-BR
  or_gemma3_27b: orProvider('or_gemma3_27b', 'google/gemma-3-27b-it:free', 'fast'),

  // Phi-4 — Microsoft, raciocínio compacto, 16K ctx, bom para reflexão
  or_phi4: orProvider('or_phi4', 'microsoft/phi-4:free', 'fast'),

  // Moonlight 16A — MoE rápido, 8B ativos de 16B total
  or_moonlight: orProvider('or_moonlight', 'moonshotai/moonlight-16a-instruct:free', 'fast'),

  // Rota automática gratuita — absorve mudanças no catálogo sem travar em model IDs antigos
  or_auto_free: orProvider('or_auto_free', 'openrouter/free', 'auto'),

  // ══════════════════════════════════════════════════════════════════════════
  // TOKENROUTER / NARAROUTE — gateway free com Kimi K3 (2.8T) via API
  // https://www.tokenrouter.com — OpenAI-compat, base https://api.tokenrouter.com/v1
  // ══════════════════════════════════════════════════════════════════════════

  tokenrouter_kimi_k3: {
    name:      'tokenrouter_kimi_k3',
    tier:      'top',
    available: () => !!process.env.TOKENROUTER_API_KEY,
    call: (args) => callOpenAICompat({
      baseUrl: process.env.TOKENROUTER_BASE_URL || 'https://api.tokenrouter.com/v1',
      apiKey:  process.env.TOKENROUTER_API_KEY,
      model:   process.env.TOKENROUTER_KIMI_MODEL || 'moonshotai/kimi-k3',
      ...args,
    }),
  },

  nararoute_kimi_k3: {
    name:      'nararoute_kimi_k3',
    tier:      'top',
    available: () => !!process.env.NARAROUTE_API_KEY,
    call: (args) => callOpenAICompat({
      baseUrl: process.env.NARAROUTE_BASE_URL || 'https://api.nararoute.com/v1',
      apiKey:  process.env.NARAROUTE_API_KEY,
      model:   process.env.NARAROUTE_KIMI_MODEL || 'kimi-k3-free',
      ...args,
    }),
  },

  // ══════════════════════════════════════════════════════════════════════════
  // GROQ — ultra-rápido, 30 RPM / 100K TPD free
  // ══════════════════════════════════════════════════════════════════════════

  groq: {
    name:      'groq',
    tier:      'fast',
    available: () => !!(process.env.GROQ_API_KEY || process.env.LLM_API_KEY),
    call: (args) => callOpenAICompat({
      baseUrl: 'https://api.groq.com/openai/v1',
      apiKey:  process.env.GROQ_API_KEY || process.env.LLM_API_KEY,
      model:   process.env.LLM_MODEL || 'qwen/qwen3.8-27b',
      ...args,
    }),
  },

  groq_large: {
    name:      'groq_large',
    tier:      'capable',
    available: () => !!(process.env.GROQ_API_KEY || process.env.LLM_API_KEY),
    call: (args) => callOpenAICompat({
      baseUrl: 'https://api.groq.com/openai/v1',
      apiKey:  process.env.GROQ_API_KEY || process.env.LLM_API_KEY,
      model:   process.env.LLM_LARGE_MODEL || 'openai/gpt-oss-120b',
      ...args,
    }),
  },

  // Groq VISÃO — multimodal grátis e rápido (Llama 4 Scout). Usa a mesma chave Groq.
  groq_vision: {
    name:      'groq_vision',
    tier:      'capable',
    available: () => !!process.env.LLM_API_KEY,
    call: (args) => callOpenAICompat({
      baseUrl: 'https://api.groq.com/openai/v1',
      apiKey:  process.env.LLM_API_KEY,
      model:   process.env.GROQ_VISION_MODEL || 'meta-llama/llama-4-scout-17b-16e-instruct',
      ...args,
    }),
  },

  // Groq Compound Beta — sistema multi-agente Groq com busca nativa
  groq_compound: {
    name:      'groq_compound',
    tier:      'capable',
    available: () => !!process.env.LLM_API_KEY,
    call: (args) => callOpenAICompat({
      baseUrl: 'https://api.groq.com/openai/v1',
      apiKey:  process.env.GROQ_API_KEY || process.env.LLM_API_KEY,
      model:   'compound-beta',
      ...args,
    }),
  },

  // ══════════════════════════════════════════════════════════════════════════
  // CEREBRAS — inferência de latência mínima (2000+ tokens/seg)
  // ══════════════════════════════════════════════════════════════════════════

  cerebras: {
    name:      'cerebras',
    tier:      'fast',
    available: () => !!process.env.CEREBRAS_API_KEY,
    call: (args) => callOpenAICompat({
      baseUrl: 'https://api.cerebras.ai/v1',
      apiKey:  process.env.CEREBRAS_API_KEY,
      model:   process.env.CEREBRAS_MODEL || 'llama3.1-8b',
      ...args,
    }),
  },

  cerebras_large: {
    name:      'cerebras_large',
    tier:      'capable',
    available: () => !!process.env.CEREBRAS_API_KEY,
    call: (args) => callOpenAICompat({
      baseUrl: 'https://api.cerebras.ai/v1',
      apiKey:  process.env.CEREBRAS_API_KEY,
      model:   process.env.CEREBRAS_LARGE_MODEL || 'llama-3.3-70b',
      ...args,
    }),
  },

  // ══════════════════════════════════════════════════════════════════════════
  // GEMINI — pago/free, 1M ctx, reasoning nativo
  // ══════════════════════════════════════════════════════════════════════════

  gemini: {
    name:      'gemini',
    tier:      'capable',
    available: () => !!process.env.GEMINI_API_KEY,
    call: (args) => callOpenAICompat({
      baseUrl: process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta/openai',
      apiKey:  process.env.GEMINI_API_KEY,
      model:   process.env.GEMINI_MODEL || 'gemini-2.5-flash',
      ...args,
    }),
  },

  gemini_pro: {
    name:      'gemini_pro',
    tier:      'top',
    available: () => !!process.env.GEMINI_API_KEY,
    call: (args) => callOpenAICompat({
      baseUrl: process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta/openai',
      apiKey:  process.env.GEMINI_API_KEY,
      model:   process.env.GEMINI_PRO_MODEL || 'gemini-2.5-pro',
      ...args,
    }),
  },

  // ══════════════════════════════════════════════════════════════════════════
  // FREELLMAPI — Proxy auto-hospedado com 34+ provedores gratuitos
  // ══════════════════════════════════════════════════════════════════════════

  // FreeLLMAPI genérico (auto-roteamento entre 635+ endpoints)
  freellmapi: freellmapiProvider,

  // FreeLLMAPI para tarefas rápidas
  freellmapi_fast: freellmapiFastProvider,

  // FreeLLMAPI para tarefas complexas
  freellmapi_complex: freellmapiComplexProvider,

  // FreeLLMAPI especializado em function-calling
  freellmapi_tools: freellmapiToolsProvider,

  // ══════════════════════════════════════════════════════════════════════════
  // AIRLLM — modelos gigantes (70B+) em pouca VRAM, 100% offline (última linha)
  // ══════════════════════════════════════════════════════════════════════════

  airllm: airllmProvider,

  // ══════════════════════════════════════════════════════════════════════════
  // FREE CLAUDE CODE — proxy multi-provider free (53+ providers, 1.3B tokens/mês)
  // ══════════════════════════════════════════════════════════════════════════

  fcc: fccProvider,
  fcc_fast: fccFastProvider,

  // ══════════════════════════════════════════════════════════════════════════
  // OUTROS PROVIDERS
  // ══════════════════════════════════════════════════════════════════════════

  openai: {
    name:      'openai',
    tier:      'top',
    available: () => !!process.env.OPENAI_API_KEY,
    call: (args) => callOpenAICompat({
      baseUrl: 'https://api.openai.com/v1',
      apiKey:  process.env.OPENAI_API_KEY,
      model:   process.env.OPENAI_MODEL || 'gpt-4o-mini',
      ...args,
    }),
  },

  mistral: {
    name:      'mistral',
    tier:      'balanced',
    available: () => !!process.env.MISTRAL_API_KEY,
    call: (args) => callOpenAICompat({
      baseUrl: 'https://api.mistral.ai/v1',
      apiKey:  process.env.MISTRAL_API_KEY,
      model:   process.env.MISTRAL_MODEL || 'mistral-small-latest',
      ...args,
    }),
  },

  huggingface: {
    name:      'huggingface',
    tier:      'balanced',
    available: () => !!process.env.HF_API_KEY,
    call: (args) => callOpenAICompat({
      baseUrl: 'https://api-inference.huggingface.co/v1',
      apiKey:  process.env.HF_API_KEY,
      model:   process.env.HF_MODEL || 'meta-llama/Llama-3.1-70B-Instruct',
      ...args,
    }),
  },

  odysseus: {
    name:      'odysseus',
    tier:      'local',
    available: () => !!process.env.ODYSSEUS_URL,
    call: (args) => callOpenAICompat({
      baseUrl: process.env.ODYSSEUS_URL || 'http://127.0.0.1:7000/v1',
      apiKey:  process.env.ODYSSEUS_API_KEY || 'odysseus',
      model:   process.env.ODYSSEUS_MODEL || 'auto',
      ...args,
    }),
  },

  // ══════════════════════════════════════════════════════════════════════════
  // OLLAMA — local, offline, sem rate limit, sem custo
  // Providers especializados: cada um usa o melhor modelo disponível para sua tarefa
  // A disponibilidade é dinâmica: checkOllamaHealth() descobre quais modelos existem
  // ══════════════════════════════════════════════════════════════════════════

  // ollama_nano — modelo ultraleve (1.5B) para classificação/rewrite/sumarização
  // Salto 3 (Auditoria 2026-09-16): corta 30-50% das chamadas que hoje vão ao 7B.
  // Instalar: ollama pull qwen2.5:1.5b
  ollama_nano: {
    name:      'ollama_nano',
    tier:      'fast',
    available: () => _ollamaHealthy && _ollamaInstalledModels.has(_pickOllamaModel('nano')),
    call: (args) => callOllamaNative({
      timeoutMs: 60000, // nano é leve; cold-start do i7 absorvido com folga
      model:   _pickOllamaModel('nano', true),
      ...args,
    }),
  },

  // ollama_fast — modelo leve 3B para respostas rápidas (<3s no i7-3770S)
  // Instalar: ollama pull llama3.2:3b
  ollama_fast: {
    name:      'ollama_fast',
    tier:      'fast',
    available: () => _ollamaHealthy && _ollamaInstalledModels.has(_pickOllamaModel('fast')),
    call: (args) => callOllamaNative({
      timeoutMs: 120000, // 2min: absorve cold-start de modelo no i7-3770S (CPU-only)
      model:   _pickOllamaModel('fast', true),
      ...args,
    }),
  },

  // ollama — modelo geral 7B balanceado (já instalado: qwen2.5:7b)
  ollama: {
    name:      'ollama',
    tier:      'balanced',
    available: () => _ollamaHealthy !== false,
    call: (args) => callOllamaNative({
      timeoutMs: 120000, // 2min: absorve cold-start de modelo no i7-3770S (CPU-only)
      model:   _pickOllamaModel('general', true),
      ...args,
    }),
  },

  // ollama_tools — melhor modelo para tool-calling (qwen2.5 tem alta acurácia)
  ollama_tools: {
    name:      'ollama_tools',
    tier:      'balanced',
    available: () => _ollamaHealthy !== false,
    call: (args) => callOllamaNative({
      timeoutMs: 120000, // 2min: absorve cold-start de modelo no i7-3770S (CPU-only)
      model:   _pickOllamaModel('tools', true),
      ...args,
    }),
  },

  // ollama_reasoning — DeepSeek-R1 local para raciocínio encadeado
  // Instalar: ollama pull deepseek-r1:8b
  ollama_reasoning: {
    name:      'ollama_reasoning',
    tier:      'capable',
    available: () => _ollamaHealthy && _ollamaInstalledModels.has(_pickOllamaModel('reasoning')),
    call: (args) => callOllamaNative({
      timeoutMs: 120000, // 2min: absorve cold-start de modelo no i7-3770S (CPU-only)
      model:   _pickOllamaModel('reasoning', true),
      ...args,
    }),
  },

  // ollama_vision — modelo multimodal local para screen_analysis
  // Instalar: ollama pull llava:7b-v1.6
  ollama_vision: {
    name:      'ollama_vision',
    tier:      'capable',
    available: () => _ollamaHealthy && _ollamaInstalledModels.has(_pickOllamaModel('vision')),
    call: (args) => callOllamaNative({
      timeoutMs: 120000, // 2min: absorve cold-start de modelo no i7-3770S (CPU-only)
      model:   _pickOllamaModel('vision', true),
      ...args,
    }),
  },

  // ollama_coder — modelo especializado em código
  // Instalar: ollama pull qwen2.5-coder:7b
  ollama_coder: {
    name:      'ollama_coder',
    tier:      'capable',
    available: () => _ollamaHealthy && _ollamaInstalledModels.has(_pickOllamaModel('coder')),
    call: (args) => callOllamaNative({
      timeoutMs: 120000, // 2min: absorve cold-start de modelo no i7-3770S (CPU-only)
      model:   _pickOllamaModel('coder', true),
      ...args,
    }),
  },

  // ollama_large — maior modelo instalado para tarefas complexas (mistral já instalado)
  ollama_large: {
    name:      'ollama_large',
    tier:      'capable',
    available: () => _ollamaHealthy !== false,
    call: (args) => callOllamaNative({
      timeoutMs: 120000, // 2min: absorve cold-start de modelo no i7-3770S (CPU-only)
      model:   _pickOllamaModel('large', true),
      ...args,
    }),
  },
};

// ─── Cadeias de roteamento por perfil ─────────────────────────────────────────
//
// Princípio Kerneo Cap. 4 — "Camadas de Competência":
//   Cada perfil usa o modelo mais adequado PRIMEIRO.
//   OpenRouter free é prioritário quando disponível (custo zero).
//   Providers pagos entram apenas como fallback ou quando OpenRouter falha.
//
const CHAINS = {

  // ── FAST: Chat/conversa, respostas instantâneas ────────────────────────────
  // Hardware: i7-3770S → cloud primeiro (0.3s) → local 3B se cloud falhar (~3s)
  fast: [
    'cerebras',          // Cerebras 8B — latência mínima (~100ms, cloud)
    'groq',              // Groq Qwen/Llama — ultra-rápido (~150ms, cloud)
    'mistral',           // Mistral API — fallback rápido confirmado
    'gemini',            // Gemini Flash — fallback confiável
    'freellmapi_fast',   // FreeLLMAPI rápido (Qwen3 30B free)
    'or_auto_free',      // OpenRouter escolhe uma rota free saudável
    'or_qwen3_30b',      // Qwen3 30B free
    'or_llama4_scout',   // Llama 4 Scout free
    'or_gemma3_27b',     // Gemma 3 27B free
    'or_phi4',           // Phi-4 free
    'or_moonlight',      // Moonlight 16A free
    'huggingface',       // HF Inference — fallback cloud adicional
    'fcc_fast',          // Free Claude Code — proxy multi-provider free
    'ollama_fast',       // llama3.2:3b local — ultra-leve ~3s no i7
    'airllm',            // AirLLM local (70B+ layer-wise) — último recurso offline
    'ollama',            // qualquer modelo instalado
  ],

  // ── SIMPLE: alias de fast ─────────────────────────────────────────────────
  simple: [
    'cerebras', 'groq', 'mistral', 'gemini', 'or_auto_free', 'or_qwen3_30b',
    'or_llama4_scout', 'or_gemma3_27b', 'or_phi4', 'huggingface', 'fcc_fast', 'ollama_fast', 'ollama',
  ],

  // ── NANO: tarefas utilitárias locais (Salto 3, Auditoria 2026-09-16) ───────
  // Query rewrite, sumarização rolante, classificação de plano, formatação de
  // tool results. 1.5B local (qwen2.5:1.5b) → nunca vai à nuvem salvo se não houver.
  // Economiza as chamadas utilitárias que hoje acordam o 7B local ou a nuvem.
  nano: [
    'ollama_nano',       // qwen2.5:1.5b — <1s por tarefa utilitária no i7
    'ollama_fast',       // 3B local — fallback se nano não instalado
    'cerebras', 'groq',  // só se NENHUM modelo local leve existir
  ],

  // ── TOOLS: Function-calling preciso ───────────────────────────────────────
  // qwen2.5:7b é excelente em tools e já está instalado
  tools: [
    'groq_large',         // Groq 70B/120B — rápido E confiável em tool-calling (cloud) ⭐
    'cerebras_large',     // Cerebras 70B — ultra-rápido
    'mistral',            // Mistral API — fallback cloud rápido
    'gemini',             // Gemini 2.5 Flash — tools nativo
    'freellmapi_tools',  // FreeLLMAPI especializado em tools (Mistral Small free)
    'or_auto_free',       // rota free automática (pode variar por capacidade)
    'or_mistral_small',   // Mistral Small 3.1 — melhor tool-calling free (backup)
    'or_deepseek_v3',     // DeepSeek V3 free
    'or_llama33_70b',     // Llama 3.3 70B free
    'or_llama4_maverick', // Llama 4 Maverick free
    'ollama_tools',       // qwen2.5:7b local — fallback offline (sem rate limit)
    'ollama',
  ],

  // ── COMPLEX: Tarefas longas, análise, escrita longa ───────────────────────
  // mistral:latest (já instalado, 7B) para offline; cloud para máxima qualidade
  complex: [
    'groq_large',         // Groq 70B/120B — rápido e confiável (cloud) ⭐
    'tokenrouter_kimi_k3', // Kimi K3 2.8T via TokenRouter — free
    'cerebras_large',     // Cerebras 70B
    'gemini',             // Gemini 2.5 Flash — 1M ctx
    'mistral',            // Mistral API
    'freellmapi_complex', // FreeLLMAPI complexo (DeepSeek V3 free)
    'or_auto_free',       // rota free automática
    'or_deepseek_v3',     // DeepSeek V3 free (backup)
    'or_qwen3_235b',      // Qwen3 235B free
    'or_llama4_maverick', // Llama 4 Maverick free
    'huggingface',        // HF Inference
    'ollama_large',       // mistral:latest local — fallback offline
    'ollama',
  ],

  // ── REASONING: Análise profunda, raciocínio encadeado ─────────────────────
  // deepseek-r1:8b local É o melhor reasoning disponível no seu hardware
  reasoning: [
    'groq_large',         // Groq 70B/120B — rápido e CONFIÁVEL (cloud) ⭐
    'tokenrouter_kimi_k3', // Kimi K3 2.8T via TokenRouter — o maior open-weight do mundo
    'cerebras_large',     // Cerebras 70B
    'gemini',             // Gemini 2.5 Flash
    'mistral',            // Mistral API
    'freellmapi',         // FreeLLMAPI genérico (auto-roteamento entre 635+ endpoints)
    'nararoute_kimi_k3',  // Kimi K3 via NaraRoute (fallback do TokenRouter)
    'fcc',                // Free Claude Code — proxy multi-provider free
    'or_auto_free',       // rota free automática
    'or_deepseek_r1',     // DeepSeek R1 free (backup)
    'or_qwen3_235b',      // Qwen3 235B free
    'or_r1t_chimera',     // R1T Chimera free
    'or_deepseek_v3',     // DeepSeek V3 free
    'huggingface',        // HF Inference
    'ollama_reasoning',   // deepseek-r1:8b local — fallback offline
    'airllm',             // AirLLM (70B+ layer-wise) — recurso final offline
    'ollama_large', 'ollama',
  ],

  // ── VISION: Análise de imagem/tela (screen_analysis) ─────────────────────
  vision: [
    'groq_vision',        // Llama 4 Scout no Groq — rápido, grátis e confiável ⭐
    'ollama_vision',      // llava local — se instalado (offline, sem cota)
    'gemini',             // Gemini 2.5 Flash — quando a cota voltar
    'gemini_pro',         // Gemini 2.5 Pro
  ],

  // ── CODE: Geração e análise de código ─────────────────────────────────────
  code: [
    'ollama_coder',       // qwen2.5-coder:7b local — se instalado
    'groq_large',         // Groq 70B — rápido e confirmado
    'gemini',             // Gemini — código e contexto longo
    'mistral',            // Mistral API
    'or_auto_free',       // rota free automática
    'or_deepseek_v3',     // DeepSeek V3 — excelente em código (cloud)
    'or_qwen3_235b',      // Qwen3 235B free
    'huggingface',
    'fcc',                // Free Claude Code — agente de código free
    'ollama_tools', 'ollama',
  ],

  // ── OFFLINE: Sem internet ─────────────────────────────────────────────────
  // Usa o melhor disponível localmente, do mais capaz ao mais leve
  offline: [
    'ollama_reasoning',   // deepseek-r1:8b (se instalado)
    'ollama_large',       // mistral:latest (já instalado)
    'ollama_tools',       // qwen2.5:7b (já instalado)
    'ollama_coder',       // qwen2.5-coder:7b (se instalado)
    'ollama_fast',        // llama3.2:3b (se instalado)
    'odysseus', 'ollama',
  ],
};

// Perfis que priorizam LOCAL no modo híbrido (privacidade/capacidade):
// raciocínio profundo, texto longo e código. Os demais (comandos, conversa curta)
// vão para a NUVEM primeiro, que é muito mais rápida em hardware modesto.
const LOCAL_FIRST_PROFILES = new Set(['reasoning', 'complex', 'code', 'offline']);

export function getChainForProfile(profile, { forceLocal = false } = {}) {
  const order = CHAINS[profile] ?? CHAINS.simple;
  const mode = routingMode(process.env, forceLocal);
  const localFirst = mode === 'local' || (mode === 'hybrid' && LOCAL_FIRST_PROFILES.has(profile));

  // Providers disponíveis, ordenados por saúde (mais confiável primeiro)
  let providers = order
    .map(name => ALL_PROVIDERS[name])
    .filter(Boolean)
    .filter(p => p.available())
    .sort((a, b) => _healthScore(b.name) - _healthScore(a.name));

  // Modos explícitos são estritos: cloud nunca tenta local e local nunca vaza dados à nuvem.
  const local = providers.filter(isLocalProvider);
  const cloud = providers.filter(p => !isLocalProvider(p));
  providers = mode === 'cloud' ? cloud
    : mode === 'local' ? local
      : localFirst ? [...local, ...cloud] : [...cloud, ...local];

  // Quando cloud-first em perfis de velocidade: promove o provider empiricamente
  // MAIS RÁPIDO (ex.: Groq 0.3s) para a frente, com base na latência real medida.
  const SPEED_PROFILES = new Set(['fast', 'simple', 'tools']);
  if (process.env.AUTO_SELECT_CLOUD !== 'false' && !localFirst && SPEED_PROFILES.has(profile) && providers.length > 1) {
    let fastest = null, fastestLat = Infinity;
    for (const p of providers) {
      const lat = _providerLatencyForProfile(p.name, profile);
      if (lat != null && lat < fastestLat) { fastest = p; fastestLat = lat; }
    }
    if (fastest && providers[0] !== fastest) {
      providers = [fastest, ...providers.filter(p => p !== fastest)];
    }
  }

  return providers;
}

function getFallbackChain({ forceLocal = false } = {}) {
  const order = process.env.LLM_FALLBACK_ORDER
    ? process.env.LLM_FALLBACK_ORDER.split(',').map(s => s.trim())
    : ['groq', 'or_deepseek_v3', 'or_qwen3_30b', 'mistral', 'gemini', 'odysseus', 'ollama'];

  const available = order
    .map(name => ALL_PROVIDERS[name])
    .filter(Boolean)
    .filter(p => p.available());
  const mode = routingMode(process.env, forceLocal);
  if (mode === 'cloud') return available.filter(p => !isLocalProvider(p));
  if (mode === 'local') return available.filter(isLocalProvider);
  return available;
}

/** NINE_ROUTE fixo — 9 estagios defensivos, barato→gratuito→local. */
export function getNineRoute() {
  const names = [
    'cerebras', 'groq', 'mistral', 'gemini',
    'or_qwen3_30b', 'or_auto_free', 'huggingface',
    'odysseus', 'ollama',
  ];
  return names.map(n => ALL_PROVIDERS[n]).filter(Boolean).filter(p => p.available());
}

/** OMNI_ROUTE — meta-roteador: escolhe cadeia por restricao. */
export function getOmniRoute({ needTools = false, needReasoning = false, needVision = false, forceLocal = false, maxLatencyMs } = {}) {
  const mode = routingMode(process.env, forceLocal);
  if (mode === 'local' || forceLocal || process.env.FORCE_OFFLINE === 'true') {
    return ['odysseus', 'ollama_tools', 'ollama_fast', 'ollama', 'ollama_large']
      .map(n => ALL_PROVIDERS[n]).filter(Boolean).filter(p => p.available());
  }
  let profile = 'complex';
  if (needVision) profile = 'vision';
  else if (needTools) profile = 'tools';
  else if (needReasoning) profile = 'reasoning';
  let chain = getChainForProfile(profile, { forceLocal });
  if (Number.isFinite(Number(maxLatencyMs))) {
    const cap = Number(maxLatencyMs);
    const fastOnly = chain.filter(p => ['fast', 'balanced', 'auto'].includes(p.tier) || isLocalProvider(p));
    if (fastOnly.length >= 2 && cap <= 15000) chain = fastOnly;
  }
  return chain;
}

/** Consenso multi-modelo: 2-3 cadeias votam, maioria vence. */
export async function consensusCall({ chains, callArgs, votesNeeded = 2, normalize, _execute } = {}) {
  const list = Array.isArray(chains) && chains.length ? chains : [['fast'], ['tools'], ['complex']];
  const norm = typeof normalize === 'function' ? normalize : (s => String(s || '').trim().toLowerCase());
  const run = typeof _execute === 'function' ? _execute : _executeWithChain;
  const results = [];
  for (const spec of list.slice(0, 3)) {
    const names = Array.isArray(spec) ? spec : [spec];
    let chain = [];
    for (const n of names) {
      if (CHAINS[n]) chain = chain.concat(getChainForProfile(n, {}));
      else if (ALL_PROVIDERS[n] && ALL_PROVIDERS[n].available()) chain.push(ALL_PROVIDERS[n]);
    }
    if (!chain.length) continue;
    try {
      const r = await run(chain, 'consensus', callArgs);
      results.push(r);
    } catch { /* cadeia falhou, proxima */ }
  }
  if (!results.length) throw new Error('Consenso falhou: nenhuma cadeia respondeu.');
  const tally = new Map();
  for (const r of results) {
    const k = norm(r.content);
    tally.set(k, (tally.get(k) || 0) + 1);
  }
  let best = null; let bestVotes = 0;
  for (const [k, v] of tally) if (v > bestVotes) { bestVotes = v; best = k; }
  const winner = results.find(r => norm(r.content) === best);
  return { ...winner, consensus: { votes: bestVotes, total: results.length, agreed: bestVotes >= votesNeeded } };
}

// ─── Seleção do perfil ────────────────────────────────────────────────────────
//
// Kerneo Cap. 2 — "Roteamento Semântico":
//   O perfil é determinado pelo tipo de tarefa, não pela mensagem bruta.
//   Agentes sofisticados detectam a natureza da tarefa antes de chamar o LLM.
//
function selectProfile({ isSimple, hasTools, offline, profile, intentType } = {}) {
  if (offline || process.env.FORCE_OFFLINE === 'true') return 'offline';
  if (profile && CHAINS[profile]) return profile;

  // Detecta reasoning por tipo de intenção
  if (intentType === 'question' || intentType === 'desabafo') return 'reasoning';

  if (hasTools) return 'tools';
  if (isSimple === true)  return 'fast';
  if (isSimple === false) return 'complex';
  return null;
}

// ─── Ollama: auto-detecção e seleção inteligente de modelos ──────────────────
//
// Hierarquias de modelos por papel — do mais desejado ao fallback.
// O router escolhe o primeiro que estiver instalado.
//
const _OLLAMA_BASE = process.env.OLLAMA_BASE_URL || 'http://localhost:11434/v1';

function getOllamaModelPriority(role) {
  const priorities = {
    // Rápido: modelos leves 1-3B para perguntas simples
    fast: [
      'llama3.2:3b', 'llama3.2:3b-instruct', 'phi3:3.8b', 'phi3:3.8b-instruct',
      'smollm2:1.7b', 'smollm2:1.7b-instruct', 'qwen2.5:3b',
    ],
    // Nano: ultraleves 1-2B para tarefas utilitárias (Salto 3)
    nano: [
      process.env.OLLAMA_NANO_MODEL,
      'qwen2.5:1.5b', 'qwen2.5:1.5b-instruct', 'qwen2.5:0.5b',
      'llama3.2:1b', 'smollm2:1.7b', 'qwen2.5:3b',
    ],
    // Geral: 7-8B balanceados — ótimos PT-BR
    general: [
      process.env.OLLAMA_MODEL,
      'qwen2.5:7b', 'qwen2.5:7b-instruct', 'qwen3:8b',
      'llama3.1:8b', 'llama3.1:8b-instruct', 'gemma2:9b',
      'mistral:latest', 'mistral:7b', 'llama3.2:3b',
    ],
    // Tools: melhor suporte a function-calling
    // mistral:latest REMOVIDO: testado com o prompt real do Samuel, devolve resposta
    // vazia em vez de tool call — não é confiável para este papel (ok em complex/general)
    tools: [
      process.env.OLLAMA_TOOLS_MODEL,
      'llama3.1:8b', 'llama3.1:8b-instruct',
      'qwen2.5:7b', 'qwen2.5:7b-instruct', 'qwen3:8b',
      'llama3.2:3b-instruct', 'qwen2.5:3b',
    ],
    // Raciocínio: chain-of-thought, análise profunda
    // Instalar: ollama pull deepseek-r1:8b
    reasoning: [
      process.env.OLLAMA_REASONING_MODEL,
      'deepseek-r1:8b', 'deepseek-r1:7b', 'deepseek-r1:14b',
      'qwen3:8b', 'qwen2.5:14b', 'mistral:latest',
      'llama3.1:8b-instruct', 'qwen2.5:7b',
    ],
    // Visão: multimodal para screen_analysis
    // Instalar: ollama pull llava:7b-v1.6
    vision: [
      process.env.OLLAMA_VISION_MODEL,
      'llava:7b-v1.6', 'llava:7b', 'llava:13b',
      'llama3.2-vision:11b', 'moondream', 'qwen2-vl:7b',
    ],
    // Código: geração e análise de código
    // Instalar: ollama pull qwen2.5-coder:7b
    coder: [
      process.env.OLLAMA_CODER_MODEL,
      'qwen2.5-coder:7b', 'qwen2.5-coder:7b-instruct',
      'codellama:7b', 'codellama:13b',
      'deepseek-coder:6.7b', 'qwen2.5:7b',
    ],
    // Grande: modelo mais capaz instalado (para complex/offline)
    large: [
      process.env.OLLAMA_LARGE_MODEL,
      'deepseek-r1:14b', 'qwen2.5:14b', 'llama3.1:8b-instruct',
      'mistral:latest', 'gemma2:9b', 'qwen3:8b',
      'deepseek-r1:8b', 'qwen2.5:7b', 'llama3.2:3b',
    ],
  };
  return priorities[role] || priorities.general;
}

// Set com nomes dos modelos instalados (preenchido por checkOllamaHealth)
let _ollamaInstalledModels = new Set();

// Mapeia papel → perfis de tarefa medidos (para auto-seleção por dados reais)
const ROLE_PROFILES = {
  fast: ['fast', 'simple'], general: ['tools', 'fast', 'simple'],
  tools: ['tools'], reasoning: ['reasoning'], large: ['complex'],
  coder: ['code'], vision: ['vision'],
};
const AUTO_MIN_SAMPLES = 3; // mínimo de respostas para confiar na média

// Latência média de um modelo nos perfis de um papel (null se amostra insuficiente)
function _modelAvgForRole(modelName, role) {
  const s = _modelStats[modelName];
  if (!s) return null;
  let count = 0, total = 0;
  for (const pf of (ROLE_PROFILES[role] || [])) {
    const p = s.byProfile?.[pf];
    if (p) { count += p.count; total += p.totalMs; }
  }
  return count >= AUTO_MIN_SAMPLES ? total / count : null;
}

// Retorna o melhor modelo instalado para o papel dado.
// AUTO-SELEÇÃO: entre os candidatos de QUALIDADE do papel (lista curada e instalados),
// escolhe o MAIS RÁPIDO segundo os dados reais medidos. Mantém a qualidade (só considera
// modelos adequados àquela tarefa) e otimiza a velocidade. Desative com OLLAMA_AUTO_SELECT=false.
function _pickOllamaModel(role, explore = false) {
  const priorities = getOllamaModelPriority(role);
  const installed  = priorities.filter(m => m && _ollamaInstalledModels.has(m));

  if (process.env.OLLAMA_AUTO_SELECT !== 'false' && installed.length > 1) {
    // Re-exploração: às vezes testa um candidato sem dados ou com dados velhos,
    // para a escolha não "congelar" numa decisão que pode ter mudado.
    if (explore) {
      const now = Date.now();
      const under = installed.filter(m => {
        const avg = _modelAvgForRole(m, role);
        const ts  = _modelStats[m]?.lastTs || 0;
        return avg == null || (now - ts > EXPLORE_STALE_MS);
      });
      if (under.length && Math.random() < EXPLORE_RATE) {
        return under[Math.floor(Math.random() * under.length)];
      }
    }
    const best = _bestModelForRole(role);
    if (best) return best.model;
  }

  if (installed.length) return installed[0]; // ordem curada (ainda sem dados suficientes)
  if (role === 'vision') return null;        // visão exige multimodal real → cai pra Gemini
  const any = [..._ollamaInstalledModels][0];
  return any || process.env.OLLAMA_MODEL || 'qwen2.5:7b';
}

// ─── Ollama health check + warmup ────────────────────────────────────────────
//
// Verifica se Ollama está rodando ao iniciar o servidor.
// Se estiver, pré-aquece o modelo para evitar latência na primeira chamada.
//

let _ollamaHealthy = null; // null=não testado, true=online, false=offline

// Deriva a base NATIVA do Ollama (sem /v1) — /v1 é só o endpoint OpenAI-compat.
// /api/tags e /api/generate são endpoints nativos e NÃO aceitam o prefixo /v1.
function _ollamaNativeBase() {
  const raw = process.env.OLLAMA_BASE_URL || 'http://localhost:11434';
  // Extrai só a origem (scheme://host:porta), ignorando qualquer caminho mal
  // configurado no .env (ex.: /v1, /api/tags). Os endpoints nativos são montados
  // sobre a origem pura, então isso é à prova de configuração errada.
  try {
    const u = new URL(raw);
    return `${u.protocol}//${u.host}`;
  } catch {
    return raw.replace(/\/v1.*$/, '').replace(/\/api.*$/, '').replace(/\/$/, '');
  }
}

let _ollamaLastCheck = 0;
let _ollamaRecheckTimer = null;

// Uma única tentativa de contato com o Ollama. Não loga nem altera estado global
// além de _ollamaHealthy/_ollamaInstalledModels. Timeout generoso porque no boot
// o event loop fica travado carregando modelos (WakeWord/embeddings) no i7-3770S.
async function _probeOllama(timeoutMs = 8000) {
  const base = _ollamaNativeBase();
  const r = await fetch(`${base}/api/tags`, { signal: AbortSignal.timeout(timeoutMs) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const data = await r.json();
  _ollamaInstalledModels = new Set((data.models || []).map(m => m.name));
  return _ollamaInstalledModels;
}

// Health check com retry e backoff. Tolera o Ollama estar "ocupado" durante o boot.
export async function checkOllamaHealth({ retries = 4, silent = false } = {}) {
  _ollamaLastCheck = Date.now();
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      await _probeOllama(8000);
      _ollamaHealthy = true;
      const summary = {
        fast:      _pickOllamaModel('fast'),
        tools:     _pickOllamaModel('tools'),
        reasoning: _pickOllamaModel('reasoning'),
        vision:    _pickOllamaModel('vision'),
      };
      logger.info('router', `Ollama ✓ — ${_ollamaInstalledModels.size} modelo(s): ${[..._ollamaInstalledModels].join(', ')}`);
      logger.info('router', `Ollama papéis → fast:${summary.fast} | tools:${summary.tools} | reasoning:${summary.reasoning} | vision:${summary.vision || '(usa cloud)'}`);
      _startOllamaRecheck();
      return true;
    } catch (e) {
      if (attempt < retries) {
        // backoff: 1s, 2s, 4s — dá tempo do boot terminar de carregar modelos
        await new Promise(res => setTimeout(res, 1000 * 2 ** (attempt - 1)));
      } else if (!silent) {
        logger.warn('router', `Ollama ✗ offline após ${retries} tentativas (${e.message}) — re-checando a cada 60s`);
      }
    }
  }
  _ollamaHealthy = false;
  _startOllamaRecheck(); // continua tentando em background
  return false;
}

// Status do Ollama para a UI (indicador 🟢/🔴 + modelos por papel).
export function getOllamaStatus() {
  return {
    healthy: _ollamaHealthy === true,
    checked: _ollamaHealthy !== null,
    first:   process.env.OLLAMA_FIRST === 'true',
    mode:    routingMode(),
    autoSelect: process.env.OLLAMA_AUTO_SELECT !== 'false',
    models:  [..._ollamaInstalledModels],
    roles:   _ollamaHealthy === true ? {
      fast:      _pickOllamaModel('fast'),
      tools:     _pickOllamaModel('tools'),
      reasoning: _pickOllamaModel('reasoning'),
      large:     _pickOllamaModel('large'),
    } : null,
  };
}

// ─── Eventos do router (para alertas proativos na UI/voz) ─────────────────────
const _routerListeners = [];
export function onRouterEvent(cb) { if (typeof cb === 'function') _routerListeners.push(cb); }
function _emitRouterEvent(ev) {
  for (const cb of _routerListeners) { try { cb(ev); } catch { /* listener não pode derrubar o router */ } }
}

// Re-verificação periódica: se o Ollama subir depois (ou cair), o router se ajusta sozinho
// e emite eventos para alertas proativos.
function _startOllamaRecheck() {
  if (_ollamaRecheckTimer) return;
  _ollamaRecheckTimer = setInterval(async () => {
    try {
      await _probeOllama(5000);
      if (_ollamaHealthy !== true) {
        _ollamaHealthy = true;
        logger.info('router', `Ollama ✓ recuperado — ${_ollamaInstalledModels.size} modelo(s) disponível(is)`);
        _emitRouterEvent({ type: 'ollama_up', message: 'Ollama voltou — modelos locais disponíveis de novo.' });
      }
    } catch {
      if (_ollamaHealthy !== false) {
        _ollamaHealthy = false;
        logger.warn('router', 'Ollama ✗ caiu — usando cloud até voltar');
        _emitRouterEvent({ type: 'ollama_down', message: 'Ollama caiu. Estou usando os modelos na nuvem por enquanto.' });
      }
    }
  }, 30000);
  _ollamaRecheckTimer.unref?.(); // não segura o processo vivo
}

async function _warmOne(model) {
  const base = _ollamaNativeBase();
  await fetch(`${base}/api/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body:    JSON.stringify({ model, prompt: '', stream: false, keep_alive: '10m' }),
    signal:  AbortSignal.timeout(45000),
  });
}

export async function warmupOllama() {
  if (_ollamaHealthy === false) return;
  if (process.env.OLLAMA_WARMUP === 'false') return;

  // Aquece UM único modelo: o principal (general = llama3.1:8b). Deixá-lo QUENTE elimina
  // o cold-start (~14s) — a 1ª resposta local já sai rápida. É só 1 modelo (~5GB); com
  // OLLAMA_MAX_LOADED_MODELS=1 o Ollama troca em vez de empilhar, sem travar a RAM.
  const model = _pickOllamaModel('general');
  if (!model) return;
  logger.info('router', `Ollama warmup: pré-carregando modelo principal ${model}…`);
  try {
    await _warmOne(model);
    logger.info('router', `Ollama warmup: ${model} pronto na RAM`);
  } catch (e) {
    logger.warn('router', `Ollama warmup ${model} falhou: ${e.message}`);
  }
}

// ─── Health tracking por provider ────────────────────────────────────────────
//
// Kerneo Cap. 7 — "Auto-observabilidade":
//   O roteador aprende com erros passados e prefere providers confiáveis.
//
const _health = {};  // { providerName: { wins, losses, window, consecutiveFailures, ... } }
const HEALTH_WINDOW = 20;

function _recordOutcome(name, success, error = null) {
  if (!_health[name]) _health[name] = { wins: 0, losses: 0, window: [], consecutiveFailures: 0 };
  const h = _health[name];
  h.window.push(success ? 1 : 0);
  if (h.window.length > HEALTH_WINDOW) h.window.shift();
  h.wins   = h.window.filter(Boolean).length;
  h.losses = h.window.length - h.wins;
  if (success) {
    h.consecutiveFailures = 0;
    h.lastSuccessAt = Date.now();
    h.lastErrorType = null;
  } else {
    h.consecutiveFailures = (h.consecutiveFailures || 0) + 1;
    h.lastFailureAt = Date.now();
    h.lastErrorType = classifyProviderError(error);
  }
  _saveRouterStateSoon();
  return h;
}

function _healthScore(name) {
  const h = _health[name];
  if (!h || h.window.length < 3) return 0.8; // score neutro para novos providers
  return h.wins / h.window.length;
}

// ─── Cooldown/Circuit-breaker ─────────────────────────────────────────────────

const _cooldowns = {};
const COOLDOWN_MS_DEFAULT = 60_000;

function _isCooling(name) {
  const until = _cooldowns[name];
  if (!until) return false;
  if (Date.now() >= until) { delete _cooldowns[name]; _saveRouterStateSoon(); return false; }
  return true;
}

function _setCooldown(name, ms = COOLDOWN_MS_DEFAULT) {
  _cooldowns[name] = Date.now() + ms;
  logger.warn('router', `⏳ ${name} cooldown ${Math.round(ms / 1000)}s`);
  _saveRouterStateSoon();
}

// ─── Core: executa com fallback ───────────────────────────────────────────────

const PROVIDER_LABELS = {
  groq: 'Groq', groq_large: 'Groq', groq_vision: 'Groq', groq_compound: 'Groq',
  cerebras: 'Cerebras', cerebras_large: 'Cerebras',
  gemini: 'Gemini', gemini_pro: 'Gemini', mistral: 'Mistral', openai: 'OpenAI',
  huggingface: 'Hugging Face', odysseus: 'Odysseus',
};
function _providerLabel(name) {
  if (name.startsWith('or_')) return 'OpenRouter';
  if (name.startsWith('ollama')) return 'modelo local';
  return PROVIDER_LABELS[name] || name;
}
function _providerTimeout(provider) {
  return isLocalProvider(provider)
    ? envInteger('LLM_LOCAL_PROVIDER_TIMEOUT_MS', 120_000, { min: 1_000, max: 10 * 60_000 })
    : envInteger('LLM_PROVIDER_TIMEOUT_MS', 10_000, { min: 1_000, max: 120_000 });
}
function _routingDeadline(chain, profileLabel, forceLocal) {
  const localRoute = routingMode(process.env, forceLocal) === 'local'
    || profileLabel === 'offline'
    || (chain.length > 0 && chain.every(isLocalProvider));
  return localRoute
    ? envInteger('LLM_LOCAL_DEADLINE_MS', 180_000, { min: 1_000, max: 15 * 60_000 })
    : envInteger('LLM_TOTAL_DEADLINE_MS', 30_000, { min: 1_000, max: 5 * 60_000 });
}

function _inputTokenEstimate(llmArgs) {
  return estimateTokens({ messages: llmArgs.messages || [], tools: llmArgs.tools || [] });
}

function _recordUsageSuccess(provider, profileLabel, latencyMs, llmArgs, result = null, outputText = '') {
  const fallbackOutput = estimateTokens(outputText || result?.content || result?.tool_calls || '');
  const usage = normalizeTokenUsage(result?._usage, {
    inputFallback: _inputTokenEstimate(llmArgs),
    outputFallback: fallbackOutput,
  });
  const recorded = _usageLedger.record({
    provider: provider.name,
    profile: profileLabel,
    success: true,
    latencyMs,
    ...usage,
    local: isLocalProvider(provider),
  });
  _saveUsageSoon();
  for (const alert of recorded.alerts) {
    _emitRouterEvent({ type: 'budget_warning', ...alert, message: alert.message });
  }
}

function _recordUsageFailure(provider, profileLabel, latencyMs, error) {
  _usageLedger.record({
    provider: provider.name,
    profile: profileLabel,
    success: false,
    latencyMs,
    errorType: classifyProviderError(error),
    local: isLocalProvider(provider),
  });
  _saveUsageSoon();
}

async function _runWithFallback(chain, llmArgs, profileLabel, hints = {}) {
  llmArgs.reasoningEffort ??= _reasoningEffortFor(profileLabel);
  if (chain.length === 0) {
    const mode = routingMode(process.env, hints.forceLocal);
    const error = new Error(`Nenhum provider disponível para o modo ${mode}.`);
    error.code = 'NO_PROVIDER_AVAILABLE';
    throw error;
  }
  const deadlineMs = _routingDeadline(chain, profileLabel, hints.forceLocal);
  return runProviderChain({
    providers: chain,
    signal: llmArgs.signal,
    deadlineMs,
    timeoutFor: _providerTimeout,
    isCooling: provider => _isCooling(provider.name),
    onSkip: provider => {
      const remaining = Math.ceil((_cooldowns[provider.name] - Date.now()) / 1000);
      logger.debug('router', `⏭ ${provider.name} (cooldown ${remaining}s)`);
    },
    onAttempt: provider => {
      logger.info('router', `🤖 ${provider.name} [${profileLabel}]`);
      _emitRouterEvent({
        type: 'provider_attempt', sessionId: hints.sessionId, provider: provider.name,
        message: `Consultando ${_providerLabel(provider.name)}…`,
      });
    },
    invoke: (provider, attempt) => provider.call({ ...llmArgs, ...attempt }),
    onSuccess: (provider, { latencyMs }, result) => {
      _recordOutcome(provider.name, true);
      _markLastResponse(provider.name, profileLabel);
      _recordLatency(provider.name, profileLabel, latencyMs);
      _recordUsageSuccess(provider, profileLabel, latencyMs, llmArgs, result);
      _emitRouterEvent({
        type: 'provider_selected', sessionId: hints.sessionId, provider: provider.name, latencyMs,
        message: `${_providerLabel(provider.name)} respondeu.`,
      });
    },
    onFailure: (provider, error, { latencyMs }) => {
      const health = _recordOutcome(provider.name, false, error);
      _recordUsageFailure(provider, profileLabel, latencyMs, error);
      const cooldownMs = cooldownForFailure(error, health.consecutiveFailures);
      if (cooldownMs > 0) _setCooldown(provider.name, cooldownMs);
      logger.warn('router', `${provider.name} falhou (${health.lastErrorType}): ${error.message.slice(0, 100)}`);
      _emitRouterEvent({
        type: 'provider_fallback', sessionId: hints.sessionId, provider: provider.name,
        reason: health.lastErrorType,
        message: `${_providerLabel(provider.name)} não respondeu. Tentando outra opção…`,
      });
    },
    onCancelled: (provider, error, { latencyMs }) => {
      _recordUsageFailure(provider, profileLabel, latencyMs, error);
    },
  });
}

// ─── API pública ──────────────────────────────────────────────────────────────

export async function callLLM(args) {
  const { hints, ...llmArgs } = args;
  const profile = selectProfile(hints || {});
  // OMNI_ROUTE: quando a tarefa declara requisitos (tools/reasoning/vision,
  // teto de latência), o meta-roteador escolhe a cadeia ideal — não uma chain fixa.
  const hasOmniHints = hints && (hints.needTools || hints.needReasoning || hints.needVision || Number.isFinite(Number(hints.maxLatencyMs)));
  const chain   = hasOmniHints
    ? getOmniRoute(hints)
    : (profile ? getChainForProfile(profile, { forceLocal: hints?.forceLocal }) : getFallbackChain({ forceLocal: hints?.forceLocal }));
  const profileLabel = hasOmniHints
    ? (hints.needVision ? 'vision' : hints.needTools ? 'tools' : hints.needReasoning ? 'reasoning' : 'omni')
    : profile;

  // NINE_ROUTE: rede de segurança em 9 degraus quando a cadeia principal esgotou.
  try {
    return await _runWithFallback(chain, llmArgs, profileLabel ?? 'fallback', hints || {});
  } catch (err) {
    // Barge-in/cancelamento: nunca re-tenta — repassa imediatamente.
    if (llmArgs.signal?.aborted || err?.name === 'AbortError') throw err;
    // NINE_ROUTE: degraus da cascata de defesa que AINDA não foram tentados nesta chain.
    const nine = getNineRoute().filter(p => !chain.some(c => c.name === p.name));
    if (!nine.length) throw err;
    logger.warn('router', `cadeia '${profileLabel ?? profile}' esgotou — acionando 9Route de defesa (${nine.length} degraus)`);
    return _runWithFallback(nine, llmArgs, 'nine_route', hints || {});
  }
}

/** Nomes da cascata 9 (para comparar cadeias sem duplicar degraus). */
function _nineRouteNames() {
  return ['cerebras', 'groq', 'mistral', 'gemini', 'or_qwen3_30b', 'or_auto_free', 'huggingface', 'odysseus', 'ollama'];
}

// ─── Streaming ────────────────────────────────────────────────────────────────

async function* streamOpenAICompat({ baseUrl, apiKey, model, messages, maxTokens = 4096, temperature = 0.7, timeoutMs = 45000, signal, reasoningEffort }) {
  const response = await fetch(`${baseUrl}/chat/completions`, {
    method:  'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type':  'application/json',
      'HTTP-Referer':  'https://samuel-ai.local',
      'X-Title':       'Samuel AI',
    },
    body:   JSON.stringify({ model, messages, max_tokens: maxTokens, temperature, stream: true, ..._effortField(model, reasoningEffort) }),
    signal: _requestSignal(signal, timeoutMs),
  });

  if (!response.ok) {
    const err = await response.text();
    const e = new Error(`HTTP ${response.status}: ${err.slice(0, 200)}`);
    e.status = response.status;
    const retryAfter = response.headers.get('retry-after');
    if (response.status === 429 && retryAfter) e.retryAfter = Number(retryAfter) * 1000;
    throw e;
  }

  const reader  = response.body.getReader();
  const decoder = new TextDecoder();
  let   buffer  = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data: ')) continue;
      const data = trimmed.slice(6);
      if (data === '[DONE]') return;
      try {
        const json  = JSON.parse(data);
        const token = json.choices?.[0]?.delta?.content;
        if (token) yield token;
      } catch { /* linha malformada — ignora */ }
    }
  }
}

// Streaming NATIVO do Ollama (/api/chat) — formato newline-delimited JSON, não SSE.
// Crucial para a velocidade percebida: o servidor dispara TTS por frase enquanto o
// modelo gera, então o Samuel começa a FALAR em ~5-10s em vez de esperar a geração
// inteira (~80s) no CPU. Usa num_ctx alto (evita o truncamento que causava "@@@@").
async function* streamOllamaNative({ model, messages, maxTokens = 4096, temperature = 0.7, numCtx = null, timeoutMs = 120000, signal }) {
  if (numCtx == null) numCtx = _adaptiveNumCtx(messages, [], maxTokens);
  const base = _ollamaNativeBase();
  const response = await fetch(`${base}/api/chat`, {
    method:  'POST',
    headers: { 'Content-Type': 'application/json' },
    body:    JSON.stringify({
      model, messages, stream: true, keep_alive: '10m',
      options: {
        num_ctx:        numCtx,
        temperature:    Math.max(temperature, 0.3),
        repeat_penalty: 1.15,
        num_predict:    maxTokens,
      },
    }),
    signal: _requestSignal(signal, timeoutMs),
  });

  if (!response.ok) {
    const err = await response.text();
    const e = new Error(`HTTP ${response.status}: ${err.slice(0, 200)}`);
    e.status = response.status;
    throw e;
  }

  const reader  = response.body.getReader();
  const decoder = new TextDecoder();
  let   buffer  = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const json  = JSON.parse(trimmed);
        const token = json.message?.content;
        if (token) yield token;
        if (json.done) return;
      } catch { /* linha parcial — ignora */ }
    }
  }
}

// Mapeia cada provider Ollama ao seu papel (para escolher o modelo no streaming)
const _OLLAMA_STREAM_ROLES = {
  ollama_fast: 'fast', ollama: 'general', ollama_tools: 'tools',
  ollama_reasoning: 'reasoning', ollama_vision: 'vision',
  ollama_coder: 'coder', ollama_large: 'large',
};

// Todos os providers que suportam streaming
const STREAM_PROVIDERS = new Set([
  'groq', 'groq_large', 'groq_compound',
  'cerebras', 'cerebras_large',
  'mistral',
  'gemini', 'gemini_pro',
  'openai',
  // Providers Ollama locais (streaming nativo)
  ...Object.keys(_OLLAMA_STREAM_ROLES),
  // Todos os providers OpenRouter
  ...Object.keys(ALL_PROVIDERS).filter(k => k.startsWith('or_')),
]);

function _streamConfig(provider) {
  const name = provider.name;
  // Providers Ollama → streaming nativo com o modelo do papel correspondente
  if (_OLLAMA_STREAM_ROLES[name]) {
    const model = _pickOllamaModel(_OLLAMA_STREAM_ROLES[name], true);
    return (args) => streamOllamaNative({ model, ...args });
  }
  if (name.startsWith('or_')) {
    const model = ALL_PROVIDERS[name]?.call.toString().match(/'([^']+:free[^']*)'/)?.[1]
      || 'openrouter/auto';
    return (args) => streamOpenAICompat({
      baseUrl: 'https://openrouter.ai/api/v1',
      apiKey:  process.env.OPENROUTER_API_KEY,
      model:   _OR_MODELS[name] || model,
      ...args,
    });
  }
  const CONFIG = {
    groq:         (args) => streamOpenAICompat({ baseUrl: 'https://api.groq.com/openai/v1',           apiKey: process.env.GROQ_API_KEY || process.env.LLM_API_KEY,         model: process.env.LLM_MODEL        || 'qwen/qwen3.8-27b',        ...args }),
    groq_large:   (args) => streamOpenAICompat({ baseUrl: 'https://api.groq.com/openai/v1',           apiKey: process.env.GROQ_API_KEY || process.env.LLM_API_KEY,         model: process.env.LLM_LARGE_MODEL  || 'openai/gpt-oss-120b',     ...args }),
    groq_compound:(args) => streamOpenAICompat({ baseUrl: 'https://api.groq.com/openai/v1',           apiKey: process.env.GROQ_API_KEY || process.env.LLM_API_KEY,         model: 'compound-beta',                                               ...args }),
    cerebras:     (args) => streamOpenAICompat({ baseUrl: 'https://api.cerebras.ai/v1',               apiKey: process.env.CEREBRAS_API_KEY,    model: process.env.CEREBRAS_MODEL   || 'llama3.1-8b',             ...args }),
    cerebras_large:(args) => streamOpenAICompat({ baseUrl: 'https://api.cerebras.ai/v1',              apiKey: process.env.CEREBRAS_API_KEY,    model: process.env.CEREBRAS_LARGE_MODEL || 'llama-3.3-70b',   ...args }),
    mistral:      (args) => streamOpenAICompat({ baseUrl: 'https://api.mistral.ai/v1',                 apiKey: process.env.MISTRAL_API_KEY,     model: process.env.MISTRAL_MODEL    || 'mistral-small-latest',         ...args }),
    gemini:       (args) => streamOpenAICompat({ baseUrl: process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta/openai', apiKey: process.env.GEMINI_API_KEY, model: process.env.GEMINI_MODEL || 'gemini-2.5-flash', ...args }),
    gemini_pro:   (args) => streamOpenAICompat({ baseUrl: process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta/openai', apiKey: process.env.GEMINI_API_KEY, model: process.env.GEMINI_PRO_MODEL || 'gemini-2.5-pro', ...args }),
    openai:       (args) => streamOpenAICompat({ baseUrl: 'https://api.openai.com/v1',                 apiKey: process.env.OPENAI_API_KEY,      model: process.env.OPENAI_MODEL     || 'gpt-4o-mini',                  ...args }),
  };
  return CONFIG[name];
}

// Mapa explícito de modelos OR para stream
const _OR_MODELS = {
  or_deepseek_r1:     'deepseek/deepseek-r1:free',
  or_qwen3_235b:      'qwen/qwen3-235b-a22b:free',
  or_nemotron:        'nvidia/llama-3.1-nemotron-ultra-253b-v1:free',
  or_r1t_chimera:     'tngtech/deepseek-r1t-chimera:free',
  or_deepseek_v3:     'deepseek/deepseek-chat-v3-0324:free',
  or_llama4_maverick: 'meta-llama/llama-4-maverick:free',
  or_llama33_70b:     'meta-llama/llama-3.3-70b-instruct:free',
  or_mistral_small:   'mistralai/mistral-small-3.1-24b-instruct:free',
  or_tulu_405b:       'allenai/llama-3.1-tulu-3-405b:free',
  or_qwen3_30b:       'qwen/qwen3-30b-a3b:free',
  or_llama4_scout:    'meta-llama/llama-4-scout:free',
  or_gemma3_27b:      'google/gemma-3-27b-it:free',
  or_phi4:            'microsoft/phi-4:free',
  or_moonlight:       'moonshotai/moonlight-16a-instruct:free',
  or_auto_free:       'openrouter/free',
};

export async function* callLLMStream(args) {
  const { hints, ...llmArgs } = args;
  // OMNI_ROUTE no streaming: mesmos requisitos do callLLM não-streamado.
  const hasOmniHints = hints && (hints.needTools || hints.needReasoning || hints.needVision || Number.isFinite(Number(hints.maxLatencyMs)));
  const profile = hasOmniHints
    ? (hints.needVision ? 'vision' : hints.needTools ? 'tools' : hints.needReasoning ? 'reasoning' : 'complex')
    : selectProfile(hints || {});
  const chain   = hasOmniHints
    ? getOmniRoute(hints)
    : (profile ? getChainForProfile(profile, { forceLocal: hints?.forceLocal }) : getFallbackChain({ forceLocal: hints?.forceLocal }));
  const errors  = [];
  const profileLabel = profile ?? 'fallback';
  llmArgs.reasoningEffort ??= _reasoningEffortFor(profileLabel);
  const deadlineMs = _routingDeadline(chain, profileLabel, hints?.forceLocal);
  const startedAt = Date.now();

  if (chain.length === 0) {
    const error = new Error(`Nenhum provider disponível para o modo ${routingMode(process.env, hints?.forceLocal)}.`);
    error.code = 'NO_PROVIDER_AVAILABLE';
    throw error;
  }

  for (const provider of chain) {
    if (_isCooling(provider.name)) continue;
    if (llmArgs.signal?.aborted) throw createAbortError();
    const remainingMs = deadlineMs - (Date.now() - startedAt);
    if (remainingMs <= 0) throw new RoutingDeadlineError(deadlineMs);
    const timeoutMs = Math.min(_providerTimeout(provider), remainingMs);
    const attemptSignal = _requestSignal(llmArgs.signal, timeoutMs);

    const streamFn = STREAM_PROVIDERS.has(provider.name) ? _streamConfig(provider) : null;
    _emitRouterEvent({
      type: 'provider_attempt', sessionId: hints?.sessionId, provider: provider.name,
      message: `Consultando ${_providerLabel(provider.name)}…`,
    });

    if (streamFn) {
      let yieldedAny = false;
      let streamedText = '';
      try {
        logger.info('router', `🌊 stream ${provider.name} [${profileLabel}]`);
        const _t0 = Date.now();
        for await (const token of streamFn({ ...llmArgs, signal: attemptSignal, timeoutMs })) {
          yieldedAny = true;
          streamedText += token;
          yield token;
        }
        _recordOutcome(provider.name, true);
        _markLastResponse(provider.name, profileLabel);
        _recordLatency(provider.name, profileLabel, Date.now() - _t0);
        _recordUsageSuccess(provider, profileLabel, Date.now() - _t0, llmArgs, null, streamedText);
        _emitRouterEvent({
          type: 'provider_selected', sessionId: hints?.sessionId, provider: provider.name,
          latencyMs: Date.now() - _t0, message: `${_providerLabel(provider.name)} respondeu.`,
        });
        return;
      } catch (err) {
        if (llmArgs.signal?.aborted) {
          _recordUsageFailure(provider, profileLabel, 0, err);
          throw createAbortError();
        }
        const health = _recordOutcome(provider.name, false, err);
        _recordUsageFailure(provider, profileLabel, 0, err);
        const cooldownMs = cooldownForFailure(err, health.consecutiveFailures);
        if (cooldownMs > 0) _setCooldown(provider.name, cooldownMs);
        logger.warn('router', `${provider.name} stream falhou: ${err.message.slice(0, 80)}`);
        errors.push(`${provider.name}: ${err.message.slice(0, 80)}`);
        if (yieldedAny) throw err; // evita misturar tokens de dois modelos na mesma resposta
        if (Date.now() - startedAt >= deadlineMs) throw new RoutingDeadlineError(deadlineMs);
        _emitRouterEvent({
          type: 'provider_fallback', sessionId: hints?.sessionId, provider: provider.name,
          reason: health.lastErrorType, message: `${_providerLabel(provider.name)} não respondeu. Tentando outra opção…`,
        });
      }
    } else {
      try {
        logger.info('router', `🤖 stream fallback (non-stream): ${provider.name}`);
        const _t0 = Date.now();
        const result = await provider.call({ ...llmArgs, signal: attemptSignal, timeoutMs });
        _recordOutcome(provider.name, true);
        _markLastResponse(provider.name, profileLabel);
        _recordLatency(provider.name, profileLabel, Date.now() - _t0);
        _recordUsageSuccess(provider, profileLabel, Date.now() - _t0, llmArgs, result);
        if (result?.content) yield result.content;
        return;
      } catch (err) {
        if (llmArgs.signal?.aborted) {
          _recordUsageFailure(provider, profileLabel, 0, err);
          throw createAbortError();
        }
        const health = _recordOutcome(provider.name, false, err);
        _recordUsageFailure(provider, profileLabel, 0, err);
        const cooldownMs = cooldownForFailure(err, health.consecutiveFailures);
        if (cooldownMs > 0) _setCooldown(provider.name, cooldownMs);
        errors.push(`${provider.name}: ${err.message.slice(0, 80)}`);
        if (Date.now() - startedAt >= deadlineMs) throw new RoutingDeadlineError(deadlineMs);
      }
    }
  }

  // NINE_ROUTE no streaming: rede de segurança com os degraus ainda não tentados.
  const nineStream = getNineRoute().filter(p => !chain.some(c => c.name === p.name));
  if (nineStream.length > 0 && !llmArgs.signal?.aborted) {
    logger.warn('router', `stream esgotou — acionando 9Route de defesa (${nineStream.length} degraus)`);
    for (const provider of nineStream) {
      if (_isCooling(provider.name)) continue;
      if (llmArgs.signal?.aborted) throw createAbortError();
      const attemptSignal = _requestSignal(llmArgs.signal, _providerTimeout(provider));
      try {
        logger.info('router', `🛡 9Route stream ${provider.name}`);
        const _t0 = Date.now();
        const result = await provider.call({ ...llmArgs, signal: attemptSignal });
        _recordOutcome(provider.name, true);
        _markLastResponse(provider.name, 'nine_route');
        _recordLatency(provider.name, 'nine_route', Date.now() - _t0);
        if (result?.content) yield result.content;
        return;
      } catch (err) {
        if (llmArgs.signal?.aborted) throw createAbortError();
        const health = _recordOutcome(provider.name, false, err);
        const cooldownMs = cooldownForFailure(err, health.consecutiveFailures);
        if (cooldownMs > 0) _setCooldown(provider.name, cooldownMs);
        errors.push(`9Route ${provider.name}: ${err.message.slice(0, 80)}`);
      }
    }
  }

  throw new Error(`Todos os providers falharam no streaming:\n${errors.join('\n')}`);
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

export async function callLLMText(prompt, systemPrompt = '', maxTokens = 2048, hints = {}) {
  const messages = [];
  if (systemPrompt) messages.push({ role: 'system', content: systemPrompt });
  messages.push({ role: 'user', content: prompt });
  const { signal, ...routeHints } = hints || {};
  const result = await callLLM({ messages, maxTokens, signal, hints: routeHints });
  return result.content || '';
}

/** Lista providers + disponibilidade + health score */
export function listProviders() {
  return Object.values(ALL_PROVIDERS).map(p => ({
    name:      p.name,
    tier:      p.tier,
    available: p.available(),
    health:    Math.round(_healthScore(p.name) * 100),
    cooling:   _isCooling(p.name),
    model:     _OR_MODELS[p.name] || null,
    local:     isLocalProvider(p),
    streaming: STREAM_PROVIDERS.has(p.name),
  }));
}

/** Prévia sanitizada da rota efetiva — útil para diagnóstico e dashboard. */
export function getRoutingPreview(profile = 'simple', hints = {}) {
  const selected = selectProfile({ ...hints, profile });
  const providers = getChainForProfile(selected, { forceLocal: hints.forceLocal });
  return {
    mode: routingMode(process.env, hints.forceLocal),
    profile: selected,
    deadlineMs: _routingDeadline(providers, selected, hints.forceLocal),
    providers: providers.map(provider => provider.name),
  };
}

/** Retorna estatísticas de roteamento para monitoramento */
// Último provider/modelo que respondeu com sucesso (para o dashboard)
let _lastResponse = null;
function _markLastResponse(providerName, profileLabel) {
  // Resolve o modelo real para providers Ollama
  let model = providerName;
  if (_OLLAMA_STREAM_ROLES[providerName]) model = _pickOllamaModel(_OLLAMA_STREAM_ROLES[providerName]);
  _lastResponse = { provider: providerName, model, profile: profileLabel, ts: Date.now() };
}
export function getLastResponse() { return _lastResponse; }

// ─── Histórico de latência (gráfico no dashboard) ─────────────────────────────
const _latencyHistory = [];          // [{ ts, ms, provider, model, profile }]
const _modelStats     = {};          // { model: { count, totalMs, min, max, local, lastTs } }
const LATENCY_MAX     = 60;          // últimas 60 respostas
const SLOW_MS         = 90000;       // acima disso → alerta de lentidão (cobre cold-start local)
let   _lastSlowAlert  = 0;

function _recordLatency(providerName, profileLabel, ms) {
  let model = providerName;
  if (_OLLAMA_STREAM_ROLES[providerName]) model = _pickOllamaModel(_OLLAMA_STREAM_ROLES[providerName]);
  _latencyHistory.push({ ts: Date.now(), ms, provider: providerName, model, profile: profileLabel });
  if (_latencyHistory.length > LATENCY_MAX) _latencyHistory.shift();

  // Estatística acumulada por modelo (para o comparador) — não rola junto com o histórico
  const local = providerName.startsWith('ollama');
  const s = _modelStats[model] || (_modelStats[model] = { model, count: 0, totalMs: 0, min: Infinity, max: 0, local, lastTs: 0, byProfile: {} });
  s.count++; s.totalMs += ms; s.min = Math.min(s.min, ms); s.max = Math.max(s.max, ms); s.lastTs = Date.now();

  // Quebra por perfil/tarefa (tools vs reasoning vs conversa…)
  const p = s.byProfile[profileLabel] || (s.byProfile[profileLabel] = { count: 0, totalMs: 0 });
  p.count++; p.totalMs += ms;

  // Persiste (debounced) e checa se o campeão daquela tarefa mudou (notificação)
  _saveModelStatsSoon();
  const role = PROFILE_ROLE[profileLabel];
  if (role) _checkChampionChange(role);

  // Alerta proativo de lentidão (no máx. 1 a cada 2min para não spammar)
  if (ms >= SLOW_MS && Date.now() - _lastSlowAlert > 120000) {
    _lastSlowAlert = Date.now();
    _emitRouterEvent({ type: 'slow_provider', message: `O modelo ${model} está lento (${Math.round(ms / 1000)}s para responder).` });
  }
}

export function getLatencyHistory() {
  const arr = _latencyHistory;
  const avg = arr.length ? Math.round(arr.reduce((s, x) => s + x.ms, 0) / arr.length) : 0;
  const last = arr[arr.length - 1] || null;
  return { history: arr, avg, last, count: arr.length };
}

// Comparador de modelos: latência média por modelo (ordenado do mais rápido ao mais lento)
export function getModelStats() {
  const models = Object.values(_modelStats).map(s => ({
    model: s.model,
    local: s.local,
    count: s.count,
    avg:   Math.round(s.totalMs / s.count),
    min:   s.min === Infinity ? 0 : s.min,
    max:   s.max,
  })).sort((a, b) => a.avg - b.avg);

  // Recomendado = modelo LOCAL mais rápido com amostra mínima (>=2); senão o mais rápido geral
  const recommended = models.find(m => m.local && m.count >= 2)?.model
                   || models.find(m => m.count >= 2)?.model
                   || models[0]?.model
                   || null;
  return { models, recommended };
}

// Comparador por TAREFA: para cada perfil, ranking de modelos por latência média.
export function getProfileStats() {
  const byProfile = {}; // profile → [{ model, local, count, avg }]
  for (const s of Object.values(_modelStats)) {
    for (const [profile, p] of Object.entries(s.byProfile)) {
      (byProfile[profile] || (byProfile[profile] = [])).push({
        model: s.model, local: s.local, count: p.count, avg: Math.round(p.totalMs / p.count),
      });
    }
  }
  return Object.entries(byProfile).map(([profile, models]) => {
    models.sort((a, b) => a.avg - b.avg);
    return { profile, models, best: models[0]?.model || null };
  }).sort((a, b) => b.models.reduce((s, m) => s + m.count, 0) - a.models.reduce((s, m) => s + m.count, 0));
}

// ─── Persistência das estatísticas (SQLite) — calibra a auto-seleção no boot ──
let _statsLoaded   = false;
let _statsSaveTimer = null;
let _routerStateLoaded = false;
let _routerStateSaveTimer = null;
let _usageStateLoaded = false;
let _usageSaveTimer = null;
export function loadModelStats() {
  if (_statsLoaded) return;
  _statsLoaded = true;
  try {
    const raw = settings.get('model_stats');
    if (raw) {
      const parsed = JSON.parse(raw);
      for (const [k, v] of Object.entries(parsed)) _modelStats[k] = v;
      logger.info('router', `Estatísticas de modelo carregadas do SQLite (${Object.keys(_modelStats).length} modelos) — auto-seleção calibrada`);
    }
  } catch { /* começa zerado se não houver/der erro */ }
  _loadRouterState();
  _loadUsageState();
}
function _saveModelStatsSoon() {
  if (!_statsLoaded || _statsSaveTimer) return;
  _statsSaveTimer = setTimeout(() => {
    _statsSaveTimer = null;
    try { settings.set('model_stats', JSON.stringify(_modelStats)); } catch { /* ignora */ }
  }, 15000);
  _statsSaveTimer.unref?.();
}

function _loadRouterState() {
  if (_routerStateLoaded) return;
  _routerStateLoaded = true;
  try {
    const raw = settings.get('router_provider_state');
    if (!raw) return;
    const parsed = JSON.parse(raw);
    for (const [name, value] of Object.entries(parsed.health || {})) {
      const window = Array.isArray(value.window) ? value.window.slice(-HEALTH_WINDOW).map(v => v ? 1 : 0) : [];
      _health[name] = {
        ...value,
        window,
        wins: window.filter(Boolean).length,
        losses: window.length - window.filter(Boolean).length,
        consecutiveFailures: Math.max(0, Number(value.consecutiveFailures) || 0),
      };
    }
    for (const [name, until] of Object.entries(parsed.cooldowns || {})) {
      if (Number(until) > Date.now()) _cooldowns[name] = Number(until);
    }
    logger.info('router', `Saúde dos providers restaurada (${Object.keys(_health).length} providers)`);
  } catch { /* estado inválido não impede o boot */ }
}

function _saveRouterStateSoon() {
  if (!_routerStateLoaded || _routerStateSaveTimer) return;
  _routerStateSaveTimer = setTimeout(() => {
    _routerStateSaveTimer = null;
    try {
      settings.set('router_provider_state', JSON.stringify({ health: _health, cooldowns: _cooldowns }));
    } catch { /* telemetria não pode derrubar uma resposta */ }
  }, 2_000);
  _routerStateSaveTimer.unref?.();
}

function _loadUsageState() {
  if (_usageStateLoaded) return;
  _usageStateLoaded = true;
  try {
    const raw = settings.get('router_usage_ledger');
    if (raw) _usageLedger.load(JSON.parse(raw));
  } catch { /* métricas antigas inválidas começam zeradas */ }
}

function _saveUsageSoon() {
  if (!_usageStateLoaded || _usageSaveTimer) return;
  _usageSaveTimer = setTimeout(() => {
    _usageSaveTimer = null;
    try { settings.set('router_usage_ledger', JSON.stringify(_usageLedger.toJSON())); }
    catch { /* telemetria não pode interromper a resposta */ }
  }, 2_000);
  _usageSaveTimer.unref?.();
}

// ─── Campeão por tarefa + notificação de troca ────────────────────────────────
const PROFILE_ROLE = { tools: 'tools', reasoning: 'reasoning', complex: 'large', fast: 'fast', simple: 'fast', code: 'coder', vision: 'vision' };
const ROLE_NAMES   = { tools: 'comandos', reasoning: 'raciocínio', large: 'tarefas longas', fast: 'conversa', coder: 'código', vision: 'visão' };
const _champions   = {}; // role → { model, avg }

// Melhor modelo LOCAL para um papel pelos dados (entre os candidatos curados instalados)
function _bestModelForRole(role) {
  const priorities = getOllamaModelPriority(role);
  const installed  = priorities.filter(m => m && _ollamaInstalledModels.has(m));
  let best = null;
  for (const m of installed) {
    const avg = _modelAvgForRole(m, role);
    if (avg != null && (best === null || avg < best.avg)) best = { model: m, avg };
  }
  return best;
}

function _checkChampionChange(role) {
  const best = _bestModelForRole(role);
  if (!best) return;
  const prev = _champions[role];
  if (prev && prev.model !== best.model && prev.avg > 0) {
    const pct = Math.round((1 - best.avg / prev.avg) * 100);
    if (pct >= 10) {
      _emitRouterEvent({
        type: 'model_switch',
        message: `Passei a usar o ${best.model} para ${ROLE_NAMES[role] || role} — ficou ${pct}% mais rápido.`,
      });
    }
  }
  _champions[role] = best;
}

// ─── Re-exploração: parâmetros ────────────────────────────────────────────────
const EXPLORE_RATE      = 0.15;            // 15% das chamadas testam um candidato sub-medido
const EXPLORE_STALE_MS  = 30 * 60 * 1000;  // dados com +30min são considerados "velhos"

// Resolve o "modelo" de um provider (ollama → modelo real; cloud → nome do provider)
function _providerModelName(providerName) {
  if (_OLLAMA_STREAM_ROLES[providerName]) return _pickOllamaModel(_OLLAMA_STREAM_ROLES[providerName]);
  return providerName;
}
// Latência média de um provider para um perfil (ou null se amostra insuficiente)
function _providerLatencyForProfile(providerName, profile) {
  const s = _modelStats[_providerModelName(providerName)];
  const p = s?.byProfile?.[profile];
  return (p && p.count >= AUTO_MIN_SAMPLES) ? p.totalMs / p.count : null;
}

export function getRouterStats() {
  const routeProfiles = ['fast', 'tools', 'complex', 'reasoning', 'code', 'vision'];
  return {
    providers:    listProviders(),
    cooldowns:    Object.entries(_cooldowns).map(([name, until]) => ({ name, remainingMs: Math.max(0, until - Date.now()) })),
    health:       Object.entries(_health).map(([name, h]) => ({
      name, wins: h.wins, losses: h.losses, score: _healthScore(name),
      consecutiveFailures: h.consecutiveFailures || 0,
      lastSuccessAt: h.lastSuccessAt || null,
      lastFailureAt: h.lastFailureAt || null,
      lastErrorType: h.lastErrorType || null,
    })),
    chainProfiles: Object.keys(CHAINS),
    lastResponse: _lastResponse,
    routing: {
      mode: routingMode(),
      routes: routeProfiles.map(profile => getRoutingPreview(profile)),
    },
    latency: getLatencyHistory(),
    models: getModelStats(),
    usage: _usageLedger.snapshot(),
  };
}
