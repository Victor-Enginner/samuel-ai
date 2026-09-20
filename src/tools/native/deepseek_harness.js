/**
 * Tool: deepseek_harness
 * Integracao com DeepSeek Harness para fine-tuning e avaliacao de modelos
 * 
 * DeepSeek Harness e uma ferramenta para fine-tuning e avaliar modelos de linguagem
 * Site: https://github.com/deepseek-ai/deepseek-harness
 * 
 * Requisitos:
 * - Configure DEEPSEEK_HARNESS_URL no .env (ex: http://localhost:8080)
 * - Configure DEEPSEEK_HARNESS_API_KEY para autenticacao
 */

import fetch from 'node-fetch';

export default {
  name: 'deepseek_harness',
  description: 'Ferramenta para fine-tuning e avaliacao de modelos de linguagem usando DeepSeek Harness. Permite treinar, avaliar e comparar modelos de IA.',
  parameters: {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        description: 'Acao a ser executada',
        enum: [
          'train_model',         // Treinar um modelo
          'evaluate_model',      // Avaliar um modelo
          'compare_models',      // Comparar modelos
          'create_dataset',      // Criar um dataset
          'list_datasets',       // Listar datasets
          'create_task',         // Criar uma tarefa de fine-tuning
          'list_tasks',          // Listar tarefas
          'get_results',         // Obter resultados de uma avaliacao
          'get_task_status',     // Obter status de uma tarefa
          'health_check',        // Verificar se o servico esta funcionando
        ],
        required: true,
      },
      
      // Model parameters
      model_name: {
        type: 'string',
        description: 'Nome do modelo',
      },
      model_type: {
        type: 'string',
        description: 'Tipo do modelo',
        enum: ['llm', 'encoder', 'decoder', 'custom'],
      },
      model_config: {
        type: 'object',
        description: 'Configuracao do modelo',
        additionalProperties: true,
      },
      
      // Training parameters
      dataset_id: {
        type: 'string',
        description: 'ID do dataset',
      },
      dataset_name: {
        type: 'string',
        description: 'Nome do dataset',
      },
      dataset_data: {
        type: 'array',
        description: 'Dados do dataset',
        items: { type: 'object', additionalProperties: true },
      },
      
      // Evaluation parameters
      evaluation_dataset: {
        type: 'string',
        description: 'Dataset para avaliacao',
      },
      evaluation_metrics: {
        type: 'array',
        description: 'Metricas para avaliacao',
        items: { type: 'string' },
        default: ['accuracy', 'loss', 'perplexity'],
      },
      
      // Task parameters
      task_id: {
        type: 'string',
        description: 'ID da tarefa',
      },
      task_name: {
        type: 'string',
        description: 'Nome da tarefa',
      },
      
      // Comparison parameters
      model_a: {
        type: 'string',
        description: 'Primeiro modelo para comparar',
      },
      model_b: {
        type: 'string',
        description: 'Segundo modelo para comparar',
      },
      comparison_metric: {
        type: 'string',
        description: 'Metrica para comparacao',
        default: 'overall_score',
      },
      
      // Filter parameters
      limit: {
        type: 'number',
        description: 'Limite de resultados',
        default: 10,
      },
    },
    required: ['action'],
  },

  async execute(params) {
    const { action } = params;
    const deepseekHarnessUrl = process.env.DEEPSEEK_HARNESS_URL || 'http://localhost:8080';
    const apiKey = process.env.DEEPSEEK_HARNESS_API_KEY;

    if (!apiKey && action !== 'health_check') {
      return {
        error: 'DEEPSEEK_HARNESS_API_KEY nao configurado no .env. Configure sua chave API do DeepSeek Harness.',
        instructions: '1. Obtenha sua chave no painel do DeepSeek Harness\n2. Adicione ao .env: DEEPSEEK_HARNESS_API_KEY=sua_chave_aqui\n3. Configure DEEPSEEK_HARNESS_URL se nao for localhost',
      };
    }

    try {
      let apiUrl = '';
      let method = 'GET';
      let payload = {};

      // Extrai parametros especificos
      const {
        model_name, model_type, model_config,
        dataset_id, dataset_name, dataset_data,
        evaluation_dataset, evaluation_metrics,
        task_id, task_name,
        model_a, model_b, comparison_metric,
        limit = 10,
      } = params;

      switch (action) {
        // Training
        case 'train_model':
          if (!model_name) return { error: 'Informe model_name para treinar.' };
          if (!dataset_id) return { error: 'Informe dataset_id para treinar.' };
          apiUrl = `${deepseekHarnessUrl}/api/v1/train`;
          method = 'POST';
          payload = {
            model_name,
            model_type: model_type || 'llm',
            dataset_id,
            config: model_config || {},
          };
          break;

        // Evaluation
        case 'evaluate_model':
          if (!model_name) return { error: 'Informe model_name para avaliar.' };
          if (!evaluation_dataset) return { error: 'Informe evaluation_dataset para avaliar.' };
          apiUrl = `${deepseekHarnessUrl}/api/v1/evaluate`;
          method = 'POST';
          payload = {
            model_name,
            dataset: evaluation_dataset,
            metrics: evaluation_metrics || ['accuracy', 'loss', 'perplexity'],
          };
          break;

        // Comparison
        case 'compare_models':
          if (!model_a || !model_b) return { error: 'Informe model_a e model_b para comparar.' };
          apiUrl = `${deepseekHarnessUrl}/api/v1/compare`;
          method = 'POST';
          payload = {
            model_a,
            model_b,
            metric: comparison_metric || 'overall_score',
          };
          break;

        // Datasets
        case 'create_dataset':
          if (!dataset_name) return { error: 'Informe dataset_name.' };
          if (!dataset_data || dataset_data.length === 0) return { error: 'Informe dataset_data.' };
          apiUrl = `${deepseekHarnessUrl}/api/v1/datasets`;
          method = 'POST';
          payload = {
            name: dataset_name,
            data: dataset_data,
          };
          break;

        case 'list_datasets':
          apiUrl = `${deepseekHarnessUrl}/api/v1/datasets`;
          if (limit) apiUrl += `?limit=${limit}`;
          break;

        // Tasks
        case 'create_task':
          if (!task_name) return { error: 'Informe task_name.' };
          if (!model_name) return { error: 'Informe model_name.' };
          apiUrl = `${deepseekHarnessUrl}/api/v1/tasks`;
          method = 'POST';
          payload = {
            name: task_name,
            model_name,
            dataset_id,
          };
          break;

        case 'list_tasks':
          apiUrl = `${deepseekHarnessUrl}/api/v1/tasks`;
          if (limit) apiUrl += `?limit=${limit}`;
          break;

        // Results
        case 'get_results':
          if (!task_id) return { error: 'Informe task_id para obter resultados.' };
          apiUrl = `${deepseekHarnessUrl}/api/v1/results/${task_id}`;
          break;

        case 'get_task_status':
          if (!task_id) return { error: 'Informe task_id para verificar status.' };
          apiUrl = `${deepseekHarnessUrl}/api/v1/tasks/${task_id}/status`;
          break;

        case 'health_check':
          apiUrl = `${deepseekHarnessUrl}/health`;
          break;

        default:
          return { error: `Acao desconhecida: ${action}` };
      }

      const headers = {
        'Content-Type': 'application/json',
        'User-Agent': 'SamuelAI/1.0',
      };

      if (apiKey) {
        headers['Authorization'] = `Bearer ${apiKey}`;
      }

      const response = await fetch(apiUrl, {
        method,
        headers,
        body: method !== 'GET' ? JSON.stringify(payload) : null,
      });

      if (!response.ok) {
        const errorText = await response.text();
        let errorMsg = `Erro na API do DeepSeek Harness: ${response.status}`;
        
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

      return formatDeepseekHarnessResponse(action, data);

    } catch (err) {
      return {
        error: `Nao foi possivel executar acao no DeepSeek Harness: ${err.message}`,
        action,
        url: process.env.DEEPSEEK_HARNESS_URL,
        instructions: '1. Inicie o DeepSeek Harness\n2. Configure no .env: DEEPSEEK_HARNESS_URL=http://localhost:8080\n3. Obtenha DEEPSEEK_HARNESS_API_KEY',
      };
    }
  },
};

function formatDeepseekHarnessResponse(action, data) {
  const defaultResponse = { success: true, data };

  if (action.includes('train')) {
    return { ...defaultResponse, training_id: data.id, message: 'Treinamento iniciado com sucesso!' };
  }

  if (action.includes('evaluate')) {
    return { ...defaultResponse, results: data.results, score: data.score, message: 'Avaliacao concluida!' };
  }

  if (action.includes('compare')) {
    return { ...defaultResponse, comparison: data.comparison, winner: data.winner, message: 'Comparacao concluida!' };
  }

  if (action.includes('dataset')) {
    switch (action) {
      case 'create_dataset':
        return { ...defaultResponse, dataset: data, message: 'Dataset criado com sucesso!' };
      case 'list_datasets':
        return { ...defaultResponse, datasets: data.datasets || data, count: data.count || data.length || 0 };
    }
  }

  if (action.includes('task')) {
    switch (action) {
      case 'create_task':
        return { ...defaultResponse, task: data, message: 'Tarefa criada com sucesso!' };
      case 'list_tasks':
        return { ...defaultResponse, tasks: data.tasks || data, count: data.count || data.length || 0 };
      case 'get_results':
        return { ...defaultResponse, results: data.results || data, message: 'Resultados obtidos!' };
      case 'get_task_status':
        return { ...defaultResponse, status: data.status, progress: data.progress, message: 'Status da tarefa obtido!' };
    }
  }

  switch (action) {
    case 'health_check':
      return { ...defaultResponse, status: data.status, version: data.version, message: 'DeepSeek Harness esta funcionando.' };
    default:
      return defaultResponse;
  }
}
