/**
 * Tool: freellmapi_tool
 * Acesso a modelos de linguagem gratuitos via FreeLLMAPI
 * 
 * FreeLLMAPI e uma API agregadora que prove acesso a 34 provedores gratuitos
 * com 635+ endpoints de modelos, roteamento inteligente e failover automatico
 * Site: https://freellmapi.co
 * GitHub: https://github.com/tashfeenahmed/freellmapi
 * 
 * Requisitos:
 * - Configure FREELLMAPI_API_KEY no .env (opcional para uso local)
 * - Ou use o endpoint publico (limitado)
 */

import fetch from 'node-fetch';

export default {
  name: 'freellmapi_tool',
  description: 'Executa requisicoes para modelos de linguagem gratuitos via FreeLLMAPI. Suporta 34+ provedores (OpenRouter, Groq, Mistral, etc.) com roteamento inteligente e failover automatico.',
  parameters: {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        description: 'Acao a ser executada',
        enum: [
          'chat',
          'completions',
          'list_models',
          'list_providers',
          'health_check',
        ],
        required: true,
      },
      model: {
        type: 'string',
        description: 'Nome do modelo a ser usado',
      },
      messages: {
        type: 'array',
        description: 'Array de mensagens para chat',
        items: {
          type: 'object',
          properties: {
            role: { type: 'string', enum: ['system', 'user', 'assistant'] },
            content: { type: 'string' },
          },
          required: ['role', 'content'],
        },
      },
      prompt: {
        type: 'string',
        description: 'Prompt para completions',
      },
      max_tokens: {
        type: 'number',
        description: 'Maximo de tokens a gerar',
        default: 500,
      },
      temperature: {
        type: 'number',
        description: 'Temperatura (0-2)',
        default: 0.7,
        minimum: 0,
        maximum: 2,
      },
      provider: {
        type: 'string',
        description: 'Provedor especifico a ser usado',
      },
      api_key: {
        type: 'string',
        description: 'Chave API do FreeLLMAPI',
      },
      base_url: {
        type: 'string',
        description: 'URL base da API',
        default: 'https://freellmapi.co/api/v1',
      },
    },
    required: ['action'],
  },

  async execute(params) {
    const { action, api_key: providedKey } = params;
    const apiKey = providedKey || process.env.FREELLMAPI_API_KEY || process.env.FREELLMAPI_KEY;
    const baseUrl = params.base_url || process.env.FREELLMAPI_URL || 'https://freellmapi.co/api/v1';

    try {
      switch (action) {
        case 'chat':
          return await executeChat(params, apiKey, baseUrl);
        case 'completions':
          return await executeCompletions(params, apiKey, baseUrl);
        case 'list_models':
          return await listModels(apiKey, baseUrl);
        case 'list_providers':
          return await listProviders(apiKey, baseUrl);
        case 'health_check':
          return await healthCheck(baseUrl);
        default:
          return { error: `Acao desconhecida: ${action}` };
      }
    } catch (err) {
      return {
        error: `Nao foi possivel executar acao no FreeLLMAPI: ${err.message}`,
        action,
        url: baseUrl,
        instructions: '1. Verifique se a API esta funcionando em https://freellmapi.co\n2. Configure FREELLMAPI_API_KEY no .env\n3. Use action: "health_check" para verificar status',
      };
    }
  },
};

async function executeChat(params, apiKey, baseUrl) {
  const { model, messages = [], max_tokens = 500, temperature = 0.7, provider } = params;

  if (!messages || messages.length === 0) {
    return {
      error: 'messages e obrigatorio para action: "chat"',
      examples: [
        { role: 'system', content: 'Voce e um assistente util' },
        { role: 'user', content: 'Ola, como voce esta?' },
      ],
    };
  }

  const payload = {
    messages,
    model: model || 'openrouter/auto',
    max_tokens,
    temperature,
    stream: false,
  };

  if (provider) payload.provider = provider;

  const headers = {
    'Content-Type': 'application/json',
    'User-Agent': 'SamuelAI/1.0',
  };

  if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;

  const response = await fetch(`${baseUrl}/chat`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errorText = await response.text();
    let errorMsg = `Erro na API do FreeLLMAPI: ${response.status}`;
    try {
      const errorData = JSON.parse(errorText);
      errorMsg = errorData.error || errorData.message || errorMsg;
    } catch (e) {}
    return { error: errorMsg, status: response.status, instructions: 'Tente com um modelo diferente' };
  }

  const data = await response.json();
  return {
    success: true,
    response: data.choices?.[0]?.message?.content || data.response || '',
    model: data.model,
    usage: data.usage,
    provider: data.provider,
    finish_reason: data.choices?.[0]?.finish_reason,
  };
}

async function executeCompletions(params, apiKey, baseUrl) {
  const { prompt, model, max_tokens = 500, temperature = 0.7, provider } = params;

  if (!prompt) return { error: 'prompt e obrigatorio para action: "completions"' };

  const payload = {
    prompt,
    model: model || 'openrouter/auto',
    max_tokens,
    temperature,
    stream: false,
  };

  if (provider) payload.provider = provider;

  const headers = {
    'Content-Type': 'application/json',
    'User-Agent': 'SamuelAI/1.0',
  };

  if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;

  const response = await fetch(`${baseUrl}/completions`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errorText = await response.text();
    let errorMsg = `Erro na API do FreeLLMAPI: ${response.status}`;
    try {
      const errorData = JSON.parse(errorText);
      errorMsg = errorData.error || errorData.message || errorMsg;
    } catch (e) {}
    return { error: errorMsg, status: response.status };
  }

  const data = await response.json();
  return {
    success: true,
    text: data.choices?.[0]?.text || data.response || '',
    model: data.model,
    usage: data.usage,
    provider: data.provider,
  };
}

async function listModels(apiKey, baseUrl) {
  const headers = { 'Content-Type': 'application/json', 'User-Agent': 'SamuelAI/1.0' };
  if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;

  const response = await fetch(`${baseUrl}/models`, { method: 'GET', headers });
  if (!response.ok) {
    const errorText = await response.text();
    return { error: `Nao foi possivel listar modelos: ${response.status}`, error_details: errorText };
  }

  const data = await response.json();
  return {
    success: true,
    models: data.models || data || [],
    count: data.models?.length || data.length || 0,
    message: `${data.models?.length || data.length || 0} modelos disponiveis`,
  };
}

async function listProviders(apiKey, baseUrl) {
  const headers = { 'Content-Type': 'application/json', 'User-Agent': 'SamuelAI/1.0' };
  if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;

  const response = await fetch(`${baseUrl}/providers`, { method: 'GET', headers });
  if (!response.ok) {
    const errorText = await response.text();
    return { error: `Nao foi possivel listar provedores: ${response.status}`, error_details: errorText };
  }

  const data = await response.json();
  return {
    success: true,
    providers: data.providers || data || [],
    count: data.providers?.length || data.length || 0,
    message: `${data.providers?.length || data.length || 0} provedores disponiveis`,
  };
}

async function healthCheck(baseUrl) {
  try {
    const response = await fetch(`${baseUrl}/health`, {
      method: 'GET',
      headers: { 'User-Agent': 'SamuelAI/1.0' },
    });

    if (response.ok) {
      const data = await response.json();
      return {
        success: true,
        status: data.status || 'healthy',
        timestamp: data.timestamp,
        version: data.version,
        message: 'FreeLLMAPI esta funcionando corretamente!',
      };
    }
    return { success: false, error: `API retornou status ${response.status}`, running: false };
  } catch (err) {
    return { success: false, error: err.message, running: false, url: baseUrl };
  }
}
