/**
 * Tool: uncensored_ai
 * Integracao com Uncensored.com AI via proxy
 * 
 * Uncensored AI e uma plataforma de modelos de linguagem sem censura
 * Site: https://uncensored.com/ai
 * 
 * Esta tool usa o proxy autenticado para acessar os modelos do Uncensored AI
 * 
 * Requisitos:
 * - Configure UNCENSORED_PROXY_URL no .env (ex: http://localhost:3000)
 * - Configure UNCENSORED_API_TOKEN para autenticacao no proxy
 */

import fetch from 'node-fetch';

export default {
  name: 'uncensored_ai',
  description: 'Interage com modelos de linguagem do Uncensored.com AI atraves de um proxy local. Permite gerar texto, completar prompts e usar os modelos sem censura.',
  parameters: {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        description: 'Acao a ser executada',
        enum: [
          'chat',              // Conversa com o modelo
          'complete',          // Completar um prompt
          'stream',            // Stream de resposta
          'list_models',       // Listar modelos disponiveis
          'get_model_info',    // Obter informacoes de um modelo
          'health_check',      // Verificar se o proxy esta funcionando
        ],
        required: true,
      },
      
      // Chat/Complete parameters
      prompt: {
        type: 'string',
        description: 'Prompt de entrada para o modelo',
      },
      messages: {
        type: 'array',
        description: 'Mensagens do historico (para chat)',
        items: {
          type: 'object',
          properties: {
            role: { type: 'string', enum: ['user', 'assistant', 'system'] },
            content: { type: 'string' },
          },
          required: ['role', 'content'],
        },
      },
      model: {
        type: 'string',
        description: 'Nome do modelo a ser usado (opcional)',
      },
      
      // Model parameters
      temperature: {
        type: 'number',
        description: 'Temperatura da geracao (0-2)',
        default: 0.7,
        minimum: 0,
        maximum: 2,
      },
      max_tokens: {
        type: 'number',
        description: 'Numero maximo de tokens na resposta',
        default: 2048,
        minimum: 1,
        maximum: 8192,
      },
      top_p: {
        type: 'number',
        description: 'Top-p sampling (0-1)',
        default: 0.9,
        minimum: 0,
        maximum: 1,
      },
      
      // Stream parameters
      stream_callback: {
        type: 'string',
        description: 'URL de callback para stream (opcional)',
      },
      
      // Filter parameters
      include_system: {
        type: 'boolean',
        description: 'Incluir modelos system no list_models',
        default: false,
      },
      include_custom: {
        type: 'boolean',
        description: 'Incluir modelos custom no list_models',
        default: true,
      },
    },
    required: ['action'],
  },

  async execute(params) {
    const { action } = params;
    const uncensoredProxyUrl = process.env.UNCENSORED_PROXY_URL || 'http://localhost:3000';
    const apiToken = process.env.UNCENSORED_API_TOKEN;

    if (!apiToken && action !== 'list_models' && action !== 'health_check') {
      return {
        error: 'UNCENSORED_API_TOKEN nao configurado no .env. Configure seu token de autenticacao.',
        instructions: '1. Configure o proxy local para Uncensored AI\n2. Obtenha seu token de sessao\n3. Adicione ao .env: UNCENSORED_API_TOKEN=seu_token_aqui\n4. Configure UNCENSORED_PROXY_URL se nao for localhost',
      };
    }

    try {
      let apiUrl = '';
      let method = 'GET';
      let payload = {};

      // Extrai parametros especificos
      const {
        prompt, messages, model,
        temperature = 0.7, max_tokens = 2048, top_p = 0.9,
        stream_callback,
        include_system = false, include_custom = true,
      } = params;

      switch (action) {
        case 'chat':
          if (!messages || messages.length === 0) return { error: 'Informe messages para chat.' };
          apiUrl = `${uncensoredProxyUrl}/api/v1/chat`;
          method = 'POST';
          payload = {
            messages,
            model,
            temperature,
            max_tokens,
            top_p,
          };
          break;

        case 'complete':
          if (!prompt) return { error: 'Informe prompt para completar.' };
          apiUrl = `${uncensoredProxyUrl}/api/v1/complete`;
          method = 'POST';
          payload = {
            prompt,
            model,
            temperature,
            max_tokens,
            top_p,
          };
          break;

        case 'stream':
          if (!prompt) return { error: 'Informe prompt para stream.' };
          apiUrl = `${uncensoredProxyUrl}/api/v1/stream`;
          method = 'POST';
          payload = {
            prompt,
            model,
            temperature,
            max_tokens,
            top_p,
            callback_url: stream_callback,
          };
          break;

        case 'list_models':
          apiUrl = `${uncensoredProxyUrl}/api/v1/models`;
          if (include_system) apiUrl += `?include_system=${include_system}`;
          if (include_custom) apiUrl += `${apiUrl.includes('?') ? '&' : '?'}include_custom=${include_custom}`;
          break;

        case 'get_model_info':
          if (!model) return { error: 'Informe model.' };
          apiUrl = `${uncensoredProxyUrl}/api/v1/models/${model}`;
          break;

        case 'health_check':
          apiUrl = `${uncensoredProxyUrl}/health`;
          break;

        default:
          return { error: `Acao desconhecida: ${action}` };
      }

      const headers = {
        'Content-Type': 'application/json',
        'User-Agent': 'SamuelAI/1.0',
      };

      if (apiToken) {
        headers['Authorization'] = `Bearer ${apiToken}`;
      }

      const response = await fetch(apiUrl, {
        method,
        headers,
        body: method !== 'GET' ? JSON.stringify(payload) : null,
      });

      if (!response.ok) {
        const errorText = await response.text();
        let errorMsg = `Erro na API do Uncensored AI: ${response.status}`;
        
        try {
          const errorData = JSON.parse(errorText);
          errorMsg = errorData.message || errorData.error || errorMsg;
        } catch (e) {
          errorMsg = errorText || errorMsg;
        }

        return {
          error: errorMsg,
          status: response.status,
        };
      }

      const data = await response.json();

      return formatUncensoredAIResponse(action, data);

    } catch (err) {
      return {
        error: `Nao foi possivel executar acao no Uncensored AI: ${err.message}`,
        action,
        url: process.env.UNCENSORED_PROXY_URL,
        instructions: '1. Inicie o proxy para Uncensored AI\n2. Configure UNCENSORED_PROXY_URL=http://localhost:3000\n3. Obtenha o token de autenticacao e configure UNCENSORED_API_TOKEN',
      };
    }
  },
};

function formatUncensoredAIResponse(action, data) {
  const defaultResponse = { success: true, data };

  switch (action) {
    case 'chat':
      return {
        ...defaultResponse,
        response: data.choices?.[0]?.message?.content || data.response || '',
        message: data.choices?.[0]?.message?.content || data.message || '',
        usage: data.usage,
        model: data.model,
      };
    case 'complete':
      return {
        ...defaultResponse,
        completion: data.choices?.[0]?.text || data.completion || '',
        usage: data.usage,
        model: data.model,
      };
    case 'stream':
      return {
        ...defaultResponse,
        stream_id: data.id,
        status: data.status,
        message: 'Stream iniciado com sucesso!',
      };
    case 'list_models':
      return {
        ...defaultResponse,
        models: data.models || data,
        count: data.count || data.length || 0,
      };
    case 'get_model_info':
      return {
        ...defaultResponse,
        model_info: data,
        name: data.name,
        description: data.description,
        capabilities: data.capabilities,
      };
    case 'health_check':
      return {
        ...defaultResponse,
        status: data.status,
        version: data.version,
        message: 'Proxy Uncensored AI esta funcionando.',
      };
    default:
      return defaultResponse;
  }
}
