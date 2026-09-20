/**
 * Tool: prime_agent
 * Integracao com PrimeIntellect AI Agent
 * 
 * Prime Agent e uma plataforma de agentes de IA para automação de workflows
 * Site: https://github.com/PrimeIntellect-ai/prime-agent
 * 
 * Requisitos:
 * - Configure PRIME_AGENT_URL no .env (ex: http://localhost:8000)
 * - Configure PRIME_AGENT_API_KEY para autenticacao
 */

import fetch from 'node-fetch';

export default {
  name: 'prime_agent',
  description: 'Executa tarefas e workflows usando PrimeIntellect AI Agent. Permite criar agentes, executar tarefas e gerenciar workflows de IA.',
  parameters: {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        description: 'Acao a ser executada',
        enum: [
          'create_agent',        // Criar um novo agente
          'update_agent',        // Atualizar um agente
          'delete_agent',        // Remover um agente
          'list_agents',         // Listar agentes
          'execute_task',        // Executar uma tarefa
          'create_workflow',     // Criar um workflow
          'run_workflow',        // Executar um workflow
          'get_status',          // Obter status de um agente ou workflow
          'list_tasks',          // Listar tarefas
          'health_check',        // Verificar se o servico esta funcionando
        ],
        required: true,
      },
      
      // Agent parameters
      agent_id: {
        type: 'string',
        description: 'ID do agente',
      },
      agent_name: {
        type: 'string',
        description: 'Nome do agente',
      },
      agent_type: {
        type: 'string',
        description: 'Tipo do agente',
        enum: ['chat', 'research', 'automation', 'analysis', 'custom'],
      },
      agent_config: {
        type: 'object',
        description: 'Configuracao do agente',
        additionalProperties: true,
      },
      
      // Task parameters
      task_id: {
        type: 'string',
        description: 'ID da tarefa',
      },
      task_description: {
        type: 'string',
        description: 'Descricao da tarefa',
      },
      task_priority: {
        type: 'string',
        description: 'Prioridade da tarefa',
        enum: ['low', 'medium', 'high', 'urgent'],
      },
      
      // Workflow parameters
      workflow_id: {
        type: 'string',
        description: 'ID do workflow',
      },
      workflow_name: {
        type: 'string',
        description: 'Nome do workflow',
      },
      workflow_steps: {
        type: 'array',
        description: 'Passos do workflow',
        items: {
          type: 'object',
          properties: {
            step_type: { type: 'string' },
            action: { type: 'string' },
            parameters: { type: 'object', additionalProperties: true },
          },
        },
      },
      
      // Input parameters
      input_text: {
        type: 'string',
        description: 'Texto de entrada para o agente ou workflow',
      },
      context: {
        type: 'object',
        description: 'Contexto adicional',
        additionalProperties: true,
      },
      
      // Filter parameters
      limit: {
        type: 'number',
        description: 'Limite de resultados',
        default: 10,
      },
      status_filter: {
        type: 'string',
        description: 'Filtrar por status',
        enum: ['active', 'inactive', 'running', 'completed', 'failed', 'all'],
      },
    },
    required: ['action'],
  },

  async execute(params) {
    const { action } = params;
    const primeAgentUrl = process.env.PRIME_AGENT_URL || 'http://localhost:8000';
    const apiKey = process.env.PRIME_AGENT_API_KEY;

    if (!apiKey && action !== 'health_check') {
      return {
        error: 'PRIME_AGENT_API_KEY nao configurado no .env. Configure sua chave API do Prime Agent.',
        instructions: '1. Obtenha sua chave no painel do Prime Agent\n2. Adicione ao .env: PRIME_AGENT_API_KEY=sua_chave_aqui\n3. Configure PRIME_AGENT_URL se nao for localhost',
      };
    }

    try {
      let apiUrl = '';
      let method = 'GET';
      let payload = {};

      // Extrai parametros especificos
      const {
        agent_id, agent_name, agent_type, agent_config,
        task_id, task_description, task_priority,
        workflow_id, workflow_name, workflow_steps,
        input_text, context,
        limit = 10, status_filter,
      } = params;

      switch (action) {
        // Agents
        case 'create_agent':
          if (!agent_name) return { error: 'Informe agent_name para criar agente.' };
          apiUrl = `${primeAgentUrl}/api/v1/agents`;
          method = 'POST';
          payload = {
            name: agent_name,
            type: agent_type || 'custom',
            config: agent_config || {},
          };
          break;

        case 'update_agent':
          if (!agent_id) return { error: 'Informe agent_id para atualizar.' };
          apiUrl = `${primeAgentUrl}/api/v1/agents/${agent_id}`;
          method = 'PATCH';
          payload = {
            name: agent_name,
            type: agent_type,
            config: agent_config,
          };
          break;

        case 'delete_agent':
          if (!agent_id) return { error: 'Informe agent_id para remover.' };
          apiUrl = `${primeAgentUrl}/api/v1/agents/${agent_id}`;
          method = 'DELETE';
          break;

        case 'list_agents':
          apiUrl = `${primeAgentUrl}/api/v1/agents`;
          if (limit) apiUrl += `?limit=${limit}`;
          if (status_filter) apiUrl += `${apiUrl.includes('?') ? '&' : '?'}status=${status_filter}`;
          break;

        // Tasks
        case 'execute_task':
          if (!agent_id && !workflow_id) return { error: 'Informe agent_id ou workflow_id.' };
          if (!input_text) return { error: 'Informe input_text para executar a tarefa.' };
          apiUrl = `${primeAgentUrl}/api/v1/execute`;
          method = 'POST';
          payload = {
            agent_id,
            workflow_id,
            input: input_text,
            context,
            priority: task_priority,
          };
          break;

        case 'list_tasks':
          apiUrl = `${primeAgentUrl}/api/v1/tasks`;
          if (agent_id) apiUrl += `?agent_id=${agent_id}`;
          if (limit) apiUrl += `${apiUrl.includes('?') ? '&' : '?'}limit=${limit}`;
          if (status_filter) apiUrl += `${apiUrl.includes('?') ? '&' : '?'}status=${status_filter}`;
          break;

        // Workflows
        case 'create_workflow':
          if (!workflow_name) return { error: 'Informe workflow_name.' };
          if (!workflow_steps || workflow_steps.length === 0) return { error: 'Informe workflow_steps.' };
          apiUrl = `${primeAgentUrl}/api/v1/workflows`;
          method = 'POST';
          payload = {
            name: workflow_name,
            steps: workflow_steps,
          };
          break;

        case 'run_workflow':
          if (!workflow_id) return { error: 'Informe workflow_id.' };
          if (!input_text) return { error: 'Informe input_text.' };
          apiUrl = `${primeAgentUrl}/api/v1/workflows/${workflow_id}/run`;
          method = 'POST';
          payload = {
            input: input_text,
            context,
          };
          break;

        // Status
        case 'get_status':
          if (!agent_id && !workflow_id) return { error: 'Informe agent_id ou workflow_id.' };
          const resourceId = agent_id || workflow_id;
          apiUrl = `${primeAgentUrl}/api/v1/status/${resourceId}`;
          break;

        case 'health_check':
          apiUrl = `${primeAgentUrl}/health`;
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
        let errorMsg = `Erro na API do Prime Agent: ${response.status}`;
        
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

      return formatPrimeAgentResponse(action, data);

    } catch (err) {
      return {
        error: `Nao foi possivel executar acao no Prime Agent: ${err.message}`,
        action,
        url: process.env.PRIME_AGENT_URL,
        instructions: '1. Inicie o Prime Agent\n2. Configure no .env: PRIME_AGENT_URL=http://localhost:8000\n3. Obtenha PRIME_AGENT_API_KEY no painel',
      };
    }
  },
};

function formatPrimeAgentResponse(action, data) {
  const defaultResponse = { success: true, data };

  if (action.includes('agent')) {
    switch (action) {
      case 'create_agent':
        return { ...defaultResponse, agent: data, message: 'Agente criado com sucesso!' };
      case 'update_agent':
        return { ...defaultResponse, agent: data, message: 'Agente atualizado com sucesso!' };
      case 'delete_agent':
        return { ...defaultResponse, message: 'Agente removido com sucesso!' };
      case 'list_agents':
        return { ...defaultResponse, agents: data.agents || data, count: data.count || data.length || 0 };
    }
  }

  if (action.includes('task')) {
    switch (action) {
      case 'execute_task':
        return { ...defaultResponse, result: data, message: 'Tarefa executada com sucesso!' };
      case 'list_tasks':
        return { ...defaultResponse, tasks: data.tasks || data, count: data.count || data.length || 0 };
    }
  }

  if (action.includes('workflow')) {
    switch (action) {
      case 'create_workflow':
        return { ...defaultResponse, workflow: data, message: 'Workflow criado com sucesso!' };
      case 'run_workflow':
        return { ...defaultResponse, result: data, message: 'Workflow executado com sucesso!' };
    }
  }

  switch (action) {
    case 'get_status':
      return { ...defaultResponse, status: data.status, details: data.details };
    case 'health_check':
      return { ...defaultResponse, status: data.status, version: data.version, message: 'Servico Prime Agent esta funcionando.' };
    default:
      return defaultResponse;
  }
}
