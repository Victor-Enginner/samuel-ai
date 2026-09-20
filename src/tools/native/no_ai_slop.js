/**
 * Tool: no_ai_slop
 * Detecta conteudo gerado por IA usando No-AI-Slop
 * 
 * No-AI-Slop e uma ferramenta para detectar texto gerado por modelos de linguagem
 * Site: https://github.com/petergyang/no-ai-slop
 * 
 * Requisitos:
 * - Configure NO_AI_SLOP_URL no .env (ex: http://localhost:8000)
 * - O servico No-AI-Slop deve estar rodando
 */

import fetch from 'node-fetch';

export default {
  name: 'no_ai_slop',
  description: 'Detecta se um texto foi gerado por IA usando a ferramenta No-AI-Slop. Analisa padroes de texto sintetico e fornece probabilidade de ser gerado por IA.',
  parameters: {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        description: 'Acao a ser executada',
        enum: [
          'detect',           // Detecta se texto e gerado por IA
          'check_batch',      // Verifica multiplos textos
          'get_models',       // Lista modelos de deteccao disponiveis
          'health_check',     // Verifica se o servico esta rodando
        ],
        required: true,
      },
      text: {
        type: 'string',
        description: 'Texto a ser analisado',
      },
      texts: {
        type: 'array',
        description: 'Lista de textos para verificar em batch',
        items: { type: 'string' },
      },
      model: {
        type: 'string',
        description: 'Modelo de deteccao a ser usado (opcional)',
      },
      threshold: {
        type: 'number',
        description: 'Limiar de probabilidade para considerar como IA (0-1)',
        default: 0.85,
        minimum: 0,
        maximum: 1,
      },
    },
    required: ['action'],
  },

  async execute(params) {
    const { action } = params;
    const noAiSlopUrl = process.env.NO_AI_SLOP_URL || 'http://localhost:8000';

    try {
      let apiUrl = '';
      let method = 'GET';
      let payload = {};

      // Extrai parametros
      const {
        text,
        texts,
        model,
        threshold = 0.85,
      } = params;

      switch (action) {
        case 'detect':
          if (!text) {
            return { error: 'Informe o parametro text para deteccao.' };
          }
          apiUrl = `${noAiSlopUrl}/api/detect`;
          method = 'POST';
          payload = {
            text,
            model: model || null,
          };
          break;

        case 'check_batch':
          if (!texts || texts.length === 0) {
            return { error: 'Informe o parametro texts (array) para verificacao em batch.' };
          }
          apiUrl = `${noAiSlopUrl}/api/detect/batch`;
          method = 'POST';
          payload = {
            texts,
            model: model || null,
          };
          break;

        case 'get_models':
          apiUrl = `${noAiSlopUrl}/api/models`;
          break;

        case 'health_check':
          apiUrl = `${noAiSlopUrl}/health`;
          break;

        default:
          return { error: `Acao desconhecida: ${action}` };
      }

      const response = await fetch(apiUrl, {
        method,
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'SamuelAI/1.0',
        },
        body: method !== 'GET' ? JSON.stringify(payload) : null,
      });

      if (!response.ok) {
        const errorText = await response.text();
        let errorMsg = `Erro na API do No-AI-Slop: ${response.status}`;
        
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

      // Formatar resposta com base na acao
      return formatNoAiSlopResponse(action, data, threshold);

    } catch (err) {
      return {
        error: `Nao foi possivel executar acao no No-AI-Slop: ${err.message}`,
        action,
        url: process.env.NO_AI_SLOP_URL,
        instructions: `1. Inicie o No-AI-Slop: python -m no_ai_slop.server
2. Configure no .env: NO_AI_SLOP_URL=http://localhost:8000`,
      };
    }
  },
};

/**
 * Formata a resposta com base na acao
 */
function formatNoAiSlopResponse(action, data, threshold) {
  const defaultResponse = { success: true, data };

  switch (action) {
    case 'detect':
      return {
        ...defaultResponse,
        is_ai: data.probability >= threshold,
        probability: data.probability,
        ai_probability: data.ai_probability,
        human_probability: data.human_probability,
        model: data.model,
        message: data.probability >= threshold 
          ? `Texto detectado como gerado por IA (${(data.probability * 100).toFixed(1)}%)`
          : `Texto detectado como humano (${((1 - data.probability) * 100).toFixed(1)}% de confianca)`,
      };

    case 'check_batch':
      return {
        ...defaultResponse,
        results: data.results || data,
        ai_detected: data.ai_detected || 0,
        human_detected: data.human_detected || 0,
        count: data.count || data.length || 0,
        message: `Verificacao em batch concluida. ${data.ai_detected || 0} textos detectados como IA.`,
      };

    case 'get_models':
      return {
        ...defaultResponse,
        models: data.models || data,
        count: data.count || data.length || 0,
      };

    case 'health_check':
      return {
        ...defaultResponse,
        status: data.status,
        version: data.version,
        uptime: data.uptime,
        message: 'Servico No-AI-Slop esta funcionando corretamente.',
      };

    default:
      return defaultResponse;
  }
}
