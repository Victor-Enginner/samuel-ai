/**
 * Tool: coolify_deploy
 * Deploy de aplicações usando Coolify
 * 
 * Coolify é uma plataforma PaaS auto-hospedada (alternativa ao Heroku/Vercel)
 * Site: https://coolify.io
 * GitHub: https://github.com/coollabsio/coolify
 * 
 * Requisitos:
 * - Coolify deve estar rodando e configurado
 * - Configure COOLIFY_URL no .env (ex: http://localhost:3000)
 * - Configure COOLIFY_API_KEY para autenticação
 */

import fetch from 'node-fetch';

export default {
  name: 'coolify_deploy',
  description: 'Implanta aplicações, sites ou serviços usando Coolify. Permite deploy de repositórios Git, Docker images e mais.',
  parameters: {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        description: 'Ação a ser executada',
        enum: [
          'deploy',           // Deploy de uma aplicação
          'redeploy',         // Redeploy de uma aplicação existente
          'delete',           // Remover uma aplicação
          'list',             // Listar aplicações
          'status',           // Verificar status de uma aplicação
          'logs',             // Obter logs de uma aplicação
        ],
        required: true,
      },
      application_id: {
        type: 'string',
        description: 'ID da aplicação no Coolify',
      },
      application_name: {
        type: 'string',
        description: 'Nome da aplicação (para listar/status)',
      },
      repository_url: {
        type: 'string',
        description: 'URL do repositório Git para deploy',
      },
      branch: {
        type: 'string',
        description: 'Branch do repositório para deploy',
        default: 'main',
      },
      buildpack: {
        type: 'string',
        description: 'Buildpack a ser usado (Node.js, Python, etc.)',
      },
      docker_image: {
        type: 'string',
        description: 'Imagem Docker para deploy',
      },
      environment: {
        type: 'object',
        description: 'Variáveis de ambiente para a aplicação',
        additionalProperties: { type: 'string' },
      },
      force_build: {
        type: 'boolean',
        description: 'Forçar rebuild independentemente de mudanças',
        default: false,
      },
      tail: {
        type: 'number',
        description: 'Número de linhas de log para recuperar (para action=logs)',
        default: 100,
      },
    },
    required: ['action'],
  },

  async execute({ 
    action, 
    application_id, 
    application_name, 
    repository_url, 
    branch = 'main', 
    buildpack, 
    docker_image, 
    environment = {}, 
    force_build = false, 
    tail = 100 
  }) {
    const coolifyUrl = process.env.COOLIFY_URL || 'http://localhost:3000';
    const apiKey = process.env.COOLIFY_API_KEY;

    if (!apiKey) {
      return {
        error: 'COOLIFY_API_KEY não configurado no .env. Configure sua chave API do Coolify.',
        instructions: '1. Obtenha sua chave no painel do Coolify
2. Adicione ao .env: COOLIFY_API_KEY=sua_chave_aqui
3. Configure COOLIFY_URL se não for localhost',
      };
    }

    try {
      let apiUrl = '';
      let method = 'GET';
      let payload = {};

      switch (action) {
        case 'deploy':
          if (!repository_url && !docker_image) {
            return { error: 'Informe repository_url ou docker_image para deploy.' };
          }
          
          apiUrl = `${coolifyUrl}/api/v1/applications`;
          method = 'POST';
          payload = {
            repository: repository_url,
            branch,
            buildpack,
            docker_image,
            environment,
          };
          break;

        case 'redeploy':
          if (!application_id) {
            return { error: 'Informe application_id para redeploy.' };
          }
          
          apiUrl = `${coolifyUrl}/api/v1/applications/${application_id}/deploy`;
          method = 'POST';
          payload = { force_build };
          break;

        case 'delete':
          if (!application_id) {
            return { error: 'Informe application_id para deletar.' };
          }
          
          apiUrl = `${coolifyUrl}/api/v1/applications/${application_id}`;
          method = 'DELETE';
          break;

        case 'list':
          apiUrl = `${coolifyUrl}/api/v1/applications`;
          method = 'GET';
          break;

        case 'status':
          if (!application_id && !application_name) {
            return { error: 'Informe application_id ou application_name para verificar status.' };
          }
          
          const appId = application_id || application_name;
          apiUrl = `${coolifyUrl}/api/v1/applications/${appId}/status`;
          method = 'GET';
          break;

        case 'logs':
          if (!application_id && !application_name) {
            return { error: 'Informe application_id ou application_name para obter logs.' };
          }
          
          const appId = application_id || application_name;
          apiUrl = `${coolifyUrl}/api/v1/applications/${appId}/logs?tail=${tail}`;
          method = 'GET';
          break;

        default:
          return { error: `Ação desconhecida: ${action}` };
      }

      const headers = {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
        'User-Agent': 'SamuelAI/1.0',
      };

      const response = await fetch(apiUrl, {
        method,
        headers,
        body: method !== 'GET' && method !== 'DELETE' ? JSON.stringify(payload) : null,
      });

      if (!response.ok) {
        const errorText = await response.text();
        let errorMsg = `Erro na API do Coolify: ${response.status}`;
        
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

      // Formatar resposta com base na ação
      switch (action) {
        case 'deploy':
          return {
            success: true,
            application_id: data.id,
            application_name: data.name,
            status: data.status,
            url: data.url,
            message: `Aplicação implantada com sucesso! URL: ${data.url}`,
          };

        case 'redeploy':
          return {
            success: true,
            application_id,
            status: data.status,
            message: `Redeploy iniciado com sucesso. Status: ${data.status}`,
          };

        case 'delete':
          return {
            success: true,
            application_id,
            message: 'Aplicação removida com sucesso.',
          };

        case 'list':
          return {
            success: true,
            applications: data.applications || data || [],
            count: data.count || data.length || 0,
          };

        case 'status':
          return {
            success: true,
            application_id: application_id || application_name,
            status: data.status,
            url: data.url,
            last_deploy: data.last_deploy,
            uptime: data.uptime,
          };

        case 'logs':
          return {
            success: true,
            application_id: application_id || application_name,
            logs: data.logs || data,
          };

        default:
          return {
            success: true,
            data,
          };
      }

    } catch (err) {
      return {
        error: `Não foi possível executar ação no Coolify: ${err.message}`,
        action,
        url: process.env.COOLIFY_URL,
      };
    }
  },
};
