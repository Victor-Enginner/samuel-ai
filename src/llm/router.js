/**
 * LLM Router — Roteamento inteligente por complexidade + fallback automático
 *
 * Modos de roteamento:
 *   simple  → Groq (ultra-rápido)  → Mistral → Ollama
 *   complex → Gemini (mais capaz)  → Groq → Mistral → Ollama
 *   tools   → Groq (melhor tool_call support) → Mistral → Gemini → Ollama
 *   offline → Ollama direto (sem internet)
 *
 * Fallback: se o provider preferido falhar, cai automaticamente na próxima opção.
 * Configuração via .env — nenhuma chave obrigatória, tudo tem fallback.
 */

import { logger } from '../monitor/logger.js';

// ─── Chamada OpenAI-compatible ────────────────────────────────────────────────

async function callOpenAICompat({ baseUrl, apiKey, model, messages, tools = [], maxTokens = 1024, temperature = 0.7 }) {
  const body = { model, messages, max_tokens: maxTokens, temperature };

  if (tools.length > 0) {
    body.tools = tools.map(t => ({
      type: 'function',
      function: {
        name:        t.name,
        description: t.description,
        parameters:  t.parameters || { type: 'object', properties: {} },
      },
    }));
    body.tool_choice = 'auto';
  }

  const response = await fetch(`${baseUrl}/chat/completions`, {
    method:  'POST',
    headers: { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body:    JSON.stringify(body),
    signal:  AbortSignal.timeout(30000),
  });

  if (!response.ok) {
    const err = await response.text();
    throw new Error(`HTTP ${response.status}: ${err.slice(0, 200)}`);
  }

  const data = await response.json();
  return data.choices[0].message;
}

// ─── Definição dos providers ──────────────────────────────────────────────────

const ALL_PROVIDERS = {

  groq: {
    name:      'groq',
    tier:      'fast',       // melhor para: respostas simples, tool_calls rápidas
    available: () => !!process.env.LLM_API_KEY,
    call: (args) => callOpenAICompat({
      baseUrl: 'https://api.groq.com/openai/v1',
      apiKey:  process.env.LLM_API_KEY,
      model:   process.env.LLM_MODEL || 'llama-3.3-70b-versatile',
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

  gemini: {
    name:      'gemini',
    tier:      'capable',    // melhor para: raciocínio complexo, análises longas
    available: () => !!process.env.GEMINI_API_KEY,
    call: (args) => callOpenAICompat({
      baseUrl: process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta/openai',
      apiKey:  process.env.GEMINI_API_KEY,
      model:   process.env.GEMINI_MODEL || 'gemini-2.5-flash',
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
      model:   process.env.ODYSSEUS_MODEL || 'default',
      ...args,
    }),
  },

  ollama: {
    name:      'ollama',
    tier:      'offline',    // sempre disponível, sem internet
    available: () => true,
    call: (args) => callOpenAICompat({
      baseUrl: process.env.OLLAMA_BASE_URL || 'http://localhost:11434/v1',
      apiKey:  'ollama',
      model:   process.env.OLLAMA_MODEL || 'llama3.2',
      ...args,
    }),
  },
};

// ─── Cadeias de roteamento por perfil ─────────────────────────────────────────

/**
 * Retorna a cadeia de providers ordenada para o perfil dado.
 * Filtra apenas os disponíveis (chave de API configurada).
 *
 * @param {'simple'|'complex'|'tools'|'offline'} profile
 */
function getChainForProfile(profile) {
  // Ordem definida por perfil — do mais adequado ao menos adequado
  const CHAINS = {
    // Simples: velocidade acima de tudo
    simple:  ['groq', 'mistral', 'huggingface', 'odysseus', 'ollama'],

    // Complexo: capacidade acima de velocidade
    complex: ['gemini', 'groq', 'mistral', 'huggingface', 'odysseus', 'ollama'],

    // Com tools: Groq tem o melhor suporte a tool_calls no free-tier
    tools:   ['groq', 'mistral', 'gemini', 'huggingface', 'odysseus', 'ollama'],

    // Offline: vai direto para local, sem tentar cloud
    offline: ['odysseus', 'ollama'],
  };

  const order = CHAINS[profile] ?? CHAINS.simple;

  return order
    .map(name => ALL_PROVIDERS[name])
    .filter(Boolean)
    .filter(p => p.available());
}

/**
 * Cadeia de fallback completa — usada quando não há perfil específico.
 * Respeita LLM_FALLBACK_ORDER do .env se definido.
 */
function getFallbackChain() {
  const order = process.env.LLM_FALLBACK_ORDER
    ? process.env.LLM_FALLBACK_ORDER.split(',').map(s => s.trim())
    : ['groq', 'mistral', 'gemini', 'huggingface', 'odysseus', 'ollama'];

  return order
    .map(name => ALL_PROVIDERS[name])
    .filter(Boolean)
    .filter(p => p.available());
}

// ─── Seleção do perfil ────────────────────────────────────────────────────────

/**
 * Decide o perfil de roteamento com base no contexto da chamada.
 *
 * @param {Object} hints
 * @param {boolean} [hints.isSimple]   - classificação do arbiter
 * @param {boolean} [hints.hasTools]   - a chamada inclui tool definitions
 * @param {boolean} [hints.offline]    - forçar modo offline
 * @param {string}  [hints.profile]    - perfil explícito ('simple'|'complex'|'tools'|'offline')
 */
function selectProfile({ isSimple, hasTools, offline, profile } = {}) {
  if (offline || process.env.FORCE_OFFLINE === 'true') return 'offline';
  if (profile && ['simple', 'complex', 'tools', 'offline'].includes(profile)) return profile;
  if (hasTools) return 'tools';
  if (isSimple === true)  return 'simple';
  if (isSimple === false) return 'complex';
  return null; // sem dica → usa cadeia padrão
}

// ─── API pública ──────────────────────────────────────────────────────────────

/**
 * Chama o LLM com roteamento inteligente + fallback automático.
 *
 * @param {Object} args
 * @param {Object} [args.hints] - { isSimple, hasTools, offline, profile }
 */
export async function callLLM(args) {
  const { hints, ...llmArgs } = args;
  const profile = selectProfile(hints || {});
  const chain   = profile ? getChainForProfile(profile) : getFallbackChain();
  const errors  = [];

  logger.debug('router', `perfil=${profile ?? 'default'} cadeia=[${chain.map(p => p.name).join(',')}]`);

  for (const provider of chain) {
    try {
      logger.info('router', `🤖 ${provider.name} (${profile ?? 'fallback'})`);
      const result = await provider.call(llmArgs);
      return result;
    } catch (err) {
      logger.warn('router', `${provider.name} falhou: ${err.message.slice(0, 80)}`);
      errors.push(`${provider.name}: ${err.message.slice(0, 80)}`);
    }
  }

  throw new Error(`Todos os providers falharam:\n${errors.join('\n')}`);
}

// ─── Streaming ────────────────────────────────────────────────────────────────

async function* streamOpenAICompat({ baseUrl, apiKey, model, messages, maxTokens = 1024, temperature = 0.7 }) {
  const response = await fetch(`${baseUrl}/chat/completions`, {
    method:  'POST',
    headers: { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body:    JSON.stringify({ model, messages, max_tokens: maxTokens, temperature, stream: true }),
    signal:  AbortSignal.timeout(30000),
  });

  if (!response.ok) {
    const err = await response.text();
    throw new Error(`HTTP ${response.status}: ${err.slice(0, 200)}`);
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
      } catch { /* ignora linhas malformadas */ }
    }
  }
}

const STREAM_PROVIDERS = new Set(['groq', 'mistral', 'gemini']);

const STREAM_CONFIG = {
  groq:    (args) => streamOpenAICompat({ baseUrl: 'https://api.groq.com/openai/v1',           apiKey: process.env.LLM_API_KEY,     model: process.env.LLM_MODEL     || 'llama-3.3-70b-versatile', ...args }),
  mistral: (args) => streamOpenAICompat({ baseUrl: 'https://api.mistral.ai/v1',                 apiKey: process.env.MISTRAL_API_KEY, model: process.env.MISTRAL_MODEL || 'mistral-small-latest',    ...args }),
  gemini:  (args) => streamOpenAICompat({ baseUrl: process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta/openai', apiKey: process.env.GEMINI_API_KEY, model: process.env.GEMINI_MODEL || 'gemini-2.5-flash', ...args }),
};

/**
 * Streaming com roteamento inteligente + fallback.
 *
 * @param {Object} args
 * @param {Object} [args.hints] - { isSimple, hasTools, offline, profile }
 */
export async function* callLLMStream(args) {
  const { hints, ...llmArgs } = args;
  const profile = selectProfile(hints || {});
  const chain   = profile ? getChainForProfile(profile) : getFallbackChain();
  const errors  = [];

  for (const provider of chain) {
    if (STREAM_PROVIDERS.has(provider.name)) {
      try {
        logger.info('router', `🌊 stream ${provider.name} (${profile ?? 'fallback'})`);
        yield* STREAM_CONFIG[provider.name](llmArgs);
        return;
      } catch (err) {
        logger.warn('router', `${provider.name} stream falhou: ${err.message.slice(0, 80)}`);
        errors.push(`${provider.name}: ${err.message.slice(0, 80)}`);
      }
    } else {
      try {
        logger.info('router', `🤖 stream fallback (non-stream): ${provider.name}`);
        const result = await provider.call(llmArgs);
        if (result?.content) yield result.content;
        return;
      } catch (err) {
        errors.push(`${provider.name}: ${err.message.slice(0, 80)}`);
      }
    }
  }

  throw new Error(`Todos os providers falharam no streaming:\n${errors.join('\n')}`);
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Versão leve — só texto, sem tools.
 * @param {string} prompt
 * @param {string} [systemPrompt]
 * @param {number} [maxTokens]
 * @param {Object} [hints] - { profile, isSimple, hasTools, offline }
 */
export async function callLLMText(prompt, systemPrompt = '', maxTokens = 512, hints = {}) {
  const messages = [];
  if (systemPrompt) messages.push({ role: 'system', content: systemPrompt });
  messages.push({ role: 'user', content: prompt });
  const result = await callLLM({ messages, maxTokens, hints });
  return result.content || '';
}

/** Lista providers configurados e disponíveis */
export function listProviders() {
  return Object.values(ALL_PROVIDERS).map(p => ({
    name:      p.name,
    tier:      p.tier,
    available: p.available(),
  }));
}
