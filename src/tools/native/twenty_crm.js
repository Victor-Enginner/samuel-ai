/**
 * Tool: twenty_crm
 * Gerenciamento de CRM com Twenty
 * 
 * Twenty e um CRM open-source (alternativa ao Salesforce)
 * Site: https://twenty.com
 * GitHub: https://github.com/twentyhq/twenty
 * 
 * Requisitos:
 * - Twenty deve estar rodando e configurado
 * - Configure TWENTY_URL no .env (ex: http://localhost:3000)
 * - Configure TWENTY_API_KEY para autenticacao
 */

import fetch from 'node-fetch';

export default {
  name: 'twenty_crm',
  description: 'Gerencia contatos, empresas, negociacoes e tarefas no CRM Twenty. Alternativa open-source ao Salesforce.',
  parameters: {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        description: 'Acao a ser executada',
        enum: [
          'create_contact',        // Criar um novo contato
          'update_contact',        // Atualizar um contato
          'search_contacts',       // Buscar contatos
          'create_company',        // Criar uma nova empresa
          'update_company',        // Atualizar uma empresa
          'search_companies',      // Buscar empresas
          'create_deal',           // Criar uma nova negociacao (deal)
          'update_deal',           // Atualizar uma negociacao
          'search_deals',          // Buscar negociacoes
          'create_task',           // Criar uma nova tarefa
          'update_task',           // Atualizar uma tarefa
          'search_tasks',          // Buscar tarefas
          'get_dashboard',         // Obter dados do dashboard
        ],
        required: true,
      },
      // Parametros para contatos
      first_name: {
        type: 'string',
        description: 'Primeiro nome (para create/update contact)',
      },
      last_name: {
        type: 'string',
        description: 'Sobrenome (para create/update contact)',
      },
      email: {
        type: 'string',
        description: 'Email (para create/update contact/company)',
      },
      phone: {
        type: 'string',
        description: 'Telefone (para create/update contact)',
      },
      company_id: {
        type: 'string',
        description: 'ID da empresa (para associar contato)',
      },
      contact_id: {
        type: 'string',
        description: 'ID do contato (para update/search)',
      },
      
      // Parametros para empresas
      company_name: {
        type: 'string',
        description: 'Nome da empresa',
      },
      company_domain: {
        type: 'string',
        description: 'Dominio da empresa',
      },
      
      // Parametros para negociacoes (deals)
      deal_name: {
        type: 'string',
        description: 'Nome da negociacao',
      },
      deal_amount: {
        type: 'number',
        description: 'Valor da negociacao',
      },
      deal_currency: {
        type: 'string',
        description: 'Moeda da negociacao (USD, BRL, EUR, etc.)',
        default: 'USD',
      },
      deal_stage: {
        type: 'string',
        description: 'Estagio da negociacao',
        enum: ['lead', 'qualified', 'proposal', 'negotiation', 'closed_won', 'closed_lost'],
      },
      deal_id: {
        type: 'string',
        description: 'ID da negociacao (para update)',
      },
      
      // Parametros para tarefas
      task_title: {
        type: 'string',
        description: 'Titulo da tarefa',
      },
      task_description: {
        type: 'string',
        description: 'Descricao da tarefa',
      },
      task_due_date: {
        type: 'string',
        description: 'Data de vencimento da tarefa (ISO date)',
      },
      task_priority: {
        type: 'string',
        description: 'Prioridade da tarefa',
        enum: ['low', 'medium', 'high', 'urgent'],
      },
      task_id: {
        type: 'string',
        description: 'ID da tarefa (para update)',
      },
      
      // Parametros de busca
      query: {
        type: 'string',
        description: 'Termo de busca',
      },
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
    const twentyUrl = process.env.TWENTY_URL || 'http://localhost:3000';
    const apiKey = process.env.TWENTY_API_KEY;

    if (!apiKey) {
      return {
        error: 'TWENTY_API_KEY nao configurado no .env. Configure sua chave API do Twenty.',
        instructions: '1. Obtenha sua chave no painel do Twenty\n2. Adicione ao .env: TWENTY_API_KEY=sua_chave_aqui\n3. Configure TWENTY_URL se nao for localhost',
      };
    }

    try {
      let apiUrl = '';
      let method = 'GET';
      let payload = {};

      // Extrai parametros especificos
      const {
        first_name, last_name, email, phone, company_id, contact_id,
        company_name, company_domain,
        deal_name, deal_amount, deal_currency, deal_stage, deal_id,
        task_title, task_description, task_due_date, task_priority, task_id,
        query, limit = 10,
      } = params;

      switch (action) {
        // Contatos
        case 'create_contact':
          apiUrl = `${twentyUrl}/api/v1/contacts`;
          method = 'POST';
          payload = {
            first_name,
            last_name,
            email,
            phone,
            company_id,
          };
          break;

        case 'update_contact':
          if (!contact_id) return { error: 'contact_id e obrigatorio para update' };
          apiUrl = `${twentyUrl}/api/v1/contacts/${contact_id}`;
          method = 'PATCH';
          payload = {
            first_name,
            last_name,
            email,
            phone,
            company_id,
          };
          break;

        case 'search_contacts':
          apiUrl = `${twentyUrl}/api/v1/contacts?q=${query || ''}&limit=${limit}`;
          break;

        // Empresas
        case 'create_company':
          apiUrl = `${twentyUrl}/api/v1/companies`;
          method = 'POST';
          payload = {
            name: company_name,
            domain: company_domain,
            email,
          };
          break;

        case 'update_company':
          if (!company_id) return { error: 'company_id e obrigatorio para update' };
          apiUrl = `${twentyUrl}/api/v1/companies/${company_id}`;
          method = 'PATCH';
          payload = {
            name: company_name,
            domain: company_domain,
            email,
          };
          break;

        case 'search_companies':
          apiUrl = `${twentyUrl}/api/v1/companies?q=${query || ''}&limit=${limit}`;
          break;

        // Negociacoes (Deals)
        case 'create_deal':
          apiUrl = `${twentyUrl}/api/v1/deals`;
          method = 'POST';
          payload = {
            name: deal_name,
            amount: deal_amount,
            currency: deal_currency,
            stage: deal_stage,
          };
          break;

        case 'update_deal':
          if (!deal_id) return { error: 'deal_id e obrigatorio para update' };
          apiUrl = `${twentyUrl}/api/v1/deals/${deal_id}`;
          method = 'PATCH';
          payload = {
            name: deal_name,
            amount: deal_amount,
            currency: deal_currency,
            stage: deal_stage,
          };
          break;

        case 'search_deals':
          apiUrl = `${twentyUrl}/api/v1/deals?q=${query || ''}&limit=${limit}`;
          break;

        // Tarefas
        case 'create_task':
          apiUrl = `${twentyUrl}/api/v1/tasks`;
          method = 'POST';
          payload = {
            title: task_title,
            description: task_description,
            due_date: task_due_date,
            priority: task_priority,
          };
          break;

        case 'update_task':
          if (!task_id) return { error: 'task_id e obrigatorio para update' };
          apiUrl = `${twentyUrl}/api/v1/tasks/${task_id}`;
          method = 'PATCH';
          payload = {
            title: task_title,
            description: task_description,
            due_date: task_due_date,
            priority: task_priority,
          };
          break;

        case 'search_tasks':
          apiUrl = `${twentyUrl}/api/v1/tasks?q=${query || ''}&limit=${limit}`;
          break;

        case 'get_dashboard':
          apiUrl = `${twentyUrl}/api/v1/dashboard`;
          break;

        default:
          return { error: `Acao desconhecida: ${action}` };
      }

      const headers = {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
        'User-Agent': 'SamuelAI/1.0',
      };

      const response = await fetch(apiUrl, {
        method,
        headers,
        body: method !== 'GET' ? JSON.stringify(payload) : null,
      });

      if (!response.ok) {
        const errorText = await response.text();
        let errorMsg = `Erro na API do Twenty: ${response.status}`;
        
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
      return formatTwentyResponse(action, data);

    } catch (err) {
      return {
        error: `Nao foi possivel executar acao no Twenty CRM: ${err.message}`,
        action,
        url: process.env.TWENTY_URL,
      };
    }
  },
};

/**
 * Formata a resposta com base na acao
 */
function formatTwentyResponse(action, data) {
  const defaultResponse = { success: true, data };

  switch (action) {
    case 'create_contact':
    case 'update_contact':
      return {
        ...defaultResponse,
        contact: data,
        message: `Contato ${action === 'create_contact' ? 'criado' : 'atualizado'} com sucesso`,
      };

    case 'search_contacts':
      return {
        ...defaultResponse,
        contacts: data.results || data,
        count: data.count || data.length || 0,
      };

    case 'create_company':
    case 'update_company':
      return {
        ...defaultResponse,
        company: data,
        message: `Empresa ${action === 'create_company' ? 'criada' : 'atualizada'} com sucesso`,
      };

    case 'search_companies':
      return {
        ...defaultResponse,
        companies: data.results || data,
        count: data.count || data.length || 0,
      };

    case 'create_deal':
    case 'update_deal':
      return {
        ...defaultResponse,
        deal: data,
        message: `Negociacao ${action === 'create_deal' ? 'criada' : 'atualizada'} com sucesso`,
      };

    case 'search_deals':
      return {
        ...defaultResponse,
        deals: data.results || data,
        count: data.count || data.length || 0,
      };

    case 'create_task':
    case 'update_task':
      return {
        ...defaultResponse,
        task: data,
        message: `Tarefa ${action === 'create_task' ? 'criada' : 'atualizada'} com sucesso`,
      };

    case 'search_tasks':
      return {
        ...defaultResponse,
        tasks: data.results || data,
        count: data.count || data.length || 0,
      };

    case 'get_dashboard':
      return {
        ...defaultResponse,
        dashboard: data,
        message: 'Dashboard carregado com sucesso',
      };

    default:
      return defaultResponse;
  }
}
