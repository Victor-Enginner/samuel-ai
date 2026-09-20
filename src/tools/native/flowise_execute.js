/**
 * Tool: flowise_execute
 * Executa um fluxo de trabalho (workflow) no Flowise
 * 
 * Flowise e um construtor visual low-code para criar agentes de IA e workflows LLM
 * Site: https://flowise.ai
 * GitHub: https://github.com/flowiseai/flowise
 * 
 * Requisitos:
 * - Flowise deve estar rodando (local ou remoto)
 * - Configure FLOWISE_URL no .env (ex: http://localhost:3000)
 * - Configure FLOWISE_API_KEY se usar autenticacao
 */

import fetch from 'node-fetch';

export default {
  name: 'flowise_execute',
  description: 'Executa um workflow especifico no Flowise. Permite interagir com fluxos de IA criados visualmente.',
  parameters: {
    type: 'object',
    properties: {
      flow_id: {
        type: 'string',
        description: 'ID ou nome do fluxo (flow) a ser executado',
      },
      chat_id: {
        type: 'string',
        description: 'ID da sessao de chat (para manter contexto)',
      },
      question: {
        type: 'string',
        description: 'Pergunta ou entrada de texto para o fluxo',
      },
      overrideConfig: {
        type: 'object',
        description: 'Configuracoes para substituir no fluxo (opcional)',
        additionalProperties: true,
      },
      history: {
        type: 'array',
        description: 'Historico de mensagens para manter contexto',
        items: {
          type: 'object',
          properties: {
            message: { type: 'string' },
            response: { type: 'string' },
          },
        },
      },
    },
    required: ['question'],
  },

  async execute({ flow_id, chat_id, question, overrideConfig, history = [] }) {
    const flowiseUrl = process.env.FLOWISE_URL || 'http://localhost:3000';
    const apiKey = process.env.FLOWISE_API_KEY;

    try {
      // Montar a URL da API
      let apiUrl = `${flowiseUrl}/api/v1/prediction`;

      // Se tiver flow_id, usar endpoint especifico
      if (flow_id) {
        apiUrl = `${flowiseUrl}/api/v1/prediction/${flow_id}`;
      }

      // Montar o payload
      const payload = {
        question,
      };

      if (overrideConfig) {
        payload.overrideConfig = overrideConfig;
      }

      if (chat_id) {
        payload.chatId = chat_id;
      }

      if (history && history.length > 0) {
        payload.history = history;
      }

      const headers = {
        'Content-Type': 'application/json',
        'User-Agent': 'SamuelAI/1.0',
      };

      if (apiKey) {
        headers['Authorization'] = `Bearer ${apiKey}`;
      }

      const response = await fetch(apiUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        const errorText = await response.text();
        let errorMsg = `Erro na API do Flowise: ${response.status}`;
        
        try {
          const errorData = JSON.parse(errorText);
          errorMsg = errorData.message || errorMsg;
        } catch (e) {
          errorMsg = errorText || errorMsg;
        }

        return {
          error: errorMsg,
          status: response.status,
        };
      }

      const data = await response.json();

      // Extrair a resposta principal
      let responseText = data.response || data.text || data.message || '';

      // Se a resposta for um objeto, tentar extrair o texto
      if (typeof responseText === 'object') {
        responseText = data.response?.text || data.response?.message || JSON.stringify(responseText);
      }

      return {
        success: true,
        response: responseText,
        chat_id: data.chatId || chat_id,
        flow_id: data.flowId || flow_id,
        metadata: {
          model: data.model,
          tokens: data.tokens,
          time: data.time,
        },
      };

    } catch (err) {
      return {
        error: `Nao foi possivel executar o fluxo no Flowise: ${err.message}`,
        url: process.env.FLOWISE_URL,
        instructions: '1. Inicie o Flowise: npm run start\n2. Configure no .env: FLOWISE_URL=http://localhost:3000\n3. Opcional: FLOWISE_API_KEY=sua_chave',
      };
    }
  },
};
