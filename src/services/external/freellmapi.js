/**
 * FreeLLMAPI Service Integration
 * 
 * FreeLLMAPI é um proxy auto-hospedado que agrega 34+ provedores de LLM gratuitos
 * em um único endpoint OpenAI-compatível com roteamento inteligente e failover automático.
 * 
 * Site: https://freellmapi.co
 * GitHub: https://github.com/tashfeenahmed/freellmapi
 * 
 * Para usar:
 * 1. Instale e execute o FreeLLMAPI localmente ou em um servidor
 * 2. Configure FREELLMAPI_URL no .env (ex: http://localhost:8000/v1)
 * 3. Opcional: Configure FREELLMAPI_API_KEY se usar autenticação
 */

/**
 * Chamada para FreeLLMAPI usando o formato OpenAI-compatível
 */
export async function callFreeLLMAPI({ 
  messages, 
  model = 'auto', 
  maxTokens = 4096, 
  temperature = 0.7, 
  tools = [],
  timeoutMs = 45000,
  signal = null
}) {
  const baseUrl = process.env.FREELLMAPI_URL || 'http://localhost:8000/v1';
  const apiKey = process.env.FREELLMAPI_API_KEY || '';
  
  const body = {
    model,
    messages,
    max_tokens: maxTokens,
    temperature,
  };
  
  // Adiciona suporte a tools (function calling)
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
  
  const headers = {
    'Content-Type': 'application/json',
  };
  
  if (apiKey) {
    headers['Authorization'] = `Bearer ${apiKey}`;
  }
  
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  const finalSignal = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
  
  try {
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: finalSignal,
    });
    
    clearTimeout(timeoutId);
    
    if (!response.ok) {
      const err = await response.text();
      const e = new Error(`FreeLLMAPI HTTP ${response.status}: ${err.slice(0, 200)}`);
      e.status = response.status;
      throw e;
    }
    
    const data = await response.json();
    const message = data.choices[0].message;
    message._usage = data.usage || null;
    return message;
    
  } catch (err) {
    clearTimeout(timeoutId);
    throw err;
  }
}

/**
 * Provider de FreeLLMAPI para o roteador de LLMs
 * Tier: 'auto' - pode ser usado para qualquer tipo de tarefa
 */
export const freellmapiProvider = {
  name: 'freellmapi',
  tier: 'auto',
  available: () => !!process.env.FREELLMAPI_URL,
  call: (args) => callFreeLLMAPI(args),
};

/**
 * Provider de FreeLLMAPI para tarefas rápidas
 */
export const freellmapiFastProvider = {
  name: 'freellmapi_fast',
  tier: 'fast',
  available: () => !!process.env.FREELLMAPI_URL,
  call: (args) => callFreeLLMAPI({ ...args, model: process.env.FREELLMAPI_FAST_MODEL || 'qwen/qwen3-30b-a3b:free' }),
};

/**
 * Provider de FreeLLMAPI para tarefas complexas
 */
export const freellmapiComplexProvider = {
  name: 'freellmapi_complex',
  tier: 'capable',
  available: () => !!process.env.FREELLMAPI_URL,
  call: (args) => callFreeLLMAPI({ ...args, model: process.env.FREELLMAPI_COMPLEX_MODEL || 'deepseek/deepseek-chat-v3-0324:free' }),
};

/**
 * Provider de FreeLLMAPI para function calling
 */
export const freellmapiToolsProvider = {
  name: 'freellmapi_tools',
  tier: 'tools',
  available: () => !!process.env.FREELLMAPI_URL,
  call: (args) => callFreeLLMAPI({ 
    ...args, 
    model: process.env.FREELLMAPI_TOOLS_MODEL || 'mistralai/mistral-small-3.1-24b-instruct:free'
  }),
};

export default {
  callFreeLLMAPI,
  freellmapiProvider,
  freellmapiFastProvider,
  freellmapiComplexProvider,
  freellmapiToolsProvider,
};
