/**
 * Tool: freellmapi_tool
 * Acesso a modelos de linguagem gratuitos via FreeLLMAPI
 * 
 * FreeLLMAPI é uma API agregadora que provê acesso a 34 provedores gratuitos
 * com 635+ endpoints de modelos, roteamento inteligente e failover automático
 * Site: https://freellmapi.co
 * GitHub: https://github.com/tashfeenahmed/freellmapi
 * 
 * Requisitos:
 * - Configure FREELLMAPI_API_KEY no .env (opcional para uso local)
 * - Ou use o endpoint público (limitado)
 */

import fetch from 'node-fetch';

export default {
  name: 'freellmapi_tool',
  description: 'Executa requisições para modelos de linguagem gratuitos via FreeLLMAPI. Suporta 34+ provedores (OpenRouter, Groq, Mistral, etc.) com roteamento inteligente e failover automático.',
  parameters: {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        description: 'Ação a ser executada',
        enum: [
          'chat',              // Conversação com modelo
          'completions',       // Completar texto
          'list_models',      // Listar modelos disponíveis
          'list_providers',    // Listar provedores disponíveis
          'health_check',      // Verificar status da API
        ],
        required: true,
      },
      
      // Parâmetros para chat
      model: {
        type: 'string',
        description: 'Nome do modelo a ser usado (ex: "openrouter/auto", "groq/llama-3.1-8b", "mistral/mistral-small")',
      },
      messages: {
        type: 'array',
        description: 'Array de mensagens para chat (formato OpenAI)',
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
        description: 'Máximo de tokens a gerar',
        default: 500,
      },
      temperature: {
        type: 'number',
        description: 'Temperatura (0-2)',
        default: 0.7,
        minimum: 0,
        maximum: 2,
      },
      
      // Opções de roteamento
      provider: {
        type: 'string',
        description: 'Provedor específico a ser usado (opcional, senão usa roteamento automático)',
      },
      use_fast: {
        type: 'boolean',
        description: 'Priorizar modelos rápidos',
        default: false,
      },
      use_cheap: {
        type: 'boolean',
        description: 'Priorizar modelos mais baratos (grátis)',
        default: true,
      },
      
      // Configuração de API
      api_key: {
        type: 'string',
        description: 'Chave API do FreeLLMAPI (opcional, usa .env se não fornecido)',
      },
      base_url: {
        type: 'string',
        description: 'URL base da API (para auto-hospedado)',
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
          return { error: `Ação desconhecida: ${action}` };
      }
    } catch (err) {
      return {
        error: `Não foi possível executar ação no FreeLLMAPI: ${err.message}`,
        action,
        url: baseUrl,
        instructions: '1. Verifique se a API está funcionando em https://freellmapi.co
2. Configure FREELLMAPI_API_KEY no .env para melhor limite
3. Use action: "health_check" para verificar status',
      };
    }
  },
};

/**
 * Executa chat com modelo via FreeLLMAPI
 */
async function executeChat(params, apiKey, baseUrl) {
  const { model, messages = [], max_tokens = 500, temperature = 0.7, provider } = params;

  if (!messages || messages.length === 0) {
    return {
      error: 'messages é obrigatório para action: "chat"',
      examples: [
        {
          role: 'system',
          content: 'Você é um assistente útil',
        },
        {
          role: 'user',
          content: 'Olá, como você está?',
        },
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

  if (provider) {
    payload.provider = provider;
  }

  const headers = {
    'Content-Type': 'application/json',
    'User-Agent': 'SamuelAI/1.0',
  };

  if (apiKey) {
    headers['Authorization'] = `Bearer ${apiKey}`;
  }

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
    } catch (e) {
      errorMsg = errorText || errorMsg;
    }

    return {
      error: errorMsg,
      status: response.status,
      instructions: 'Tente com um modelo diferente ou verifique suas chaves API',
    };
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

/**
 * Executa completions via FreeLLMAPI
 */
async function executeCompletions(params, apiKey, baseUrl) {
  const { prompt, model, max_tokens = 500, temperature = 0.7, provider } = params;

  if (!prompt) {
    return { error: 'prompt é obrigatório para action: "completions"' };
  }

  const payload = {
    prompt,
    model: model || 'openrouter/auto',
    max_tokens,
    temperature,
    stream: false,
  };

  if (provider) {
    payload.provider = provider;
  }

  const headers = {
    'Content-Type': 'application/json',
    'User-Agent': 'SamuelAI/1.0',
  };

  if (apiKey) {
    headers['Authorization'] = `Bearer ${apiKey}`;
  }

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
    } catch (e) {
      errorMsg = errorText || errorMsg;
    }

    return {
      error: errorMsg,
      status: response.status,
    };
  }

  const data = await response.json();

  return {
    success: true,
    text: data.choices?.[0]?.text || data.response || '',
    model: data.model,
    usage: data.usage,
    provider: data.provider,
    finish_reason: data.choices?.[0]?.finish_reason,
  };
}

/**
 * Lista modelos disponíveis
 */
async function listModels(apiKey, baseUrl) {
  const headers = {
    'Content-Type': 'application/json',
    'User-Agent': 'SamuelAI/1.0',
  };

  if (apiKey) {
    headers['Authorization'] = `Bearer ${apiKey}`;
  }

  const response = await fetch(`${baseUrl}/models`, {
    method: 'GET',
    headers,
  });

  if (!response.ok) {
    const errorText = await response.text();
    return {
      error: `Não foi possível listar modelos: ${response.status}`,
      error_details: errorText,
    };
  }

  const data = await response.json();

  return {
    success: true,
    models: data.models || data || [],
    count: data.models?.length || data.length || 0,
    message: `${data.models?.length || data.length || 0} modelos disponíveis`,
  };
}

/**
 * Lista provedores disponíveis
 */
async function listProviders(apiKey, baseUrl) {
  const headers = {
    'Content-Type': 'application/json',
    'User-Agent': 'SamuelAI/1.0',
  };

  if (apiKey) {
    headers['Authorization'] = `Bearer ${apiKey}`;
  }

  const response = await fetch(`${baseUrl}/providers`, {
    method: 'GET',
    headers,
  });

  if (!response.ok) {
    const errorText = await response.text();
    return {
      error: `Não foi possível listar provedores: ${response.status}`,
      error_details: errorText,
    };
  }

  const data = await response.json();

  return {
    success: true,
    providers: data.providers || data || [],
    count: data.providers?.length || data.length || 0,
    message: `${data.providers?.length || data.length || 0} provedores disponíveis`,
  };
}

/**
 * Verifica status da API
 */
async function healthCheck(baseUrl) {
  try {
    const response = await fetch(`${baseUrl}/health`, {
      method: 'GET',
      headers: {
        'User-Agent': 'SamuelAI/1.0',
      },
    });

    if (response.ok) {
      const data = await response.json();
      return {
        success: true,
        status: data.status || 'healthy',
        timestamp: data.timestamp,
        version: data.version,
        message: 'FreeLLMAPI está funcionando corretamente!',
      };
    }

    return {
      success: false,
      error: `API retornou status ${response.status}`,
      running: false,
    };
  } catch (err) {
    return {
      success: false,
      error: err.message,
      running: false,
      url: baseUrl,
    };
  }
}
