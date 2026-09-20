/**
 * Tool: open_notebook
 * Gerenciamento de notebooks com Open Notebook
 * 
 * Open Notebook e uma aplicacao de notebook open-source similar ao Notion
 * Site: https://github.com/lfnovo/open-notebook
 * 
 * Requisitos:
 * - Configure OPEN_NOTEBOOK_URL no .env (ex: http://localhost:3000)
 * - Configure OPEN_NOTEBOOK_API_KEY para autenticacao
 */

import fetch from 'node-fetch';

export default {
  name: 'open_notebook',
  description: 'Gerencia notebooks, paginas e bases de conhecimento usando Open Notebook. Alternativa open-source ao Notion para organizacao de informacoes.',
  parameters: {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        description: 'Acao a ser executada',
        enum: [
          // Notebooks
          'create_notebook',     // Criar um novo notebook
          'update_notebook',     // Atualizar um notebook
          'delete_notebook',     // Remover um notebook
          'list_notebooks',      // Listar notebooks
          'get_notebook',        // Obter detalhes de um notebook
          
          // Pages
          'create_page',         // Criar uma nova pagina
          'update_page',         // Atualizar uma pagina
          'delete_page',         // Remover uma pagina
          'list_pages',          // Listar paginas
          'get_page',            // Obter detalhes de uma pagina
          'search_pages',        // Buscar paginas
          
          // Blocks
          'create_block',        // Criar um novo bloco
          'update_block',        // Atualizar um bloco
          'delete_block',        // Remover um bloco
          'list_blocks',         // Listar blocos de uma pagina
          
          // Database
          'create_database',     // Criar uma nova base de dados
          'update_database',     // Atualizar uma base de dados
          'query_database',      // Consultar uma base de dados
          
          // Import/Export
          'import_notion',       // Importar do Notion
          'export_markdown',     // Exportar como Markdown
          'export_pdf',          // Exportar como PDF
          
          // Utilities
          'search',              // Busca global
          'get_stats',           // Obter estatisticas
        ],
        required: true,
      },
      
      // Notebook parameters
      notebook_id: {
        type: 'string',
        description: 'ID do notebook',
      },
      notebook_name: {
        type: 'string',
        description: 'Nome do notebook',
      },
      notebook_icon: {
        type: 'string',
        description: 'Icone do notebook (emoji ou URL)',
      },
      notebook_color: {
        type: 'string',
        description: 'Cor do notebook (hex ou nome)',
      },
      
      // Page parameters
      page_id: {
        type: 'string',
        description: 'ID da pagina',
      },
      parent_id: {
        type: 'string',
        description: 'ID da pagina pai (para hierarquia)',
      },
      page_title: {
        type: 'string',
        description: 'Titulo da pagina',
      },
      page_content: {
        type: 'string',
        description: 'Conteudo da pagina (Markdown)',
      },
      page_template: {
        type: 'string',
        description: 'Template para a pagina',
      },
      
      // Block parameters
      block_id: {
        type: 'string',
        description: 'ID do bloco',
      },
      block_type: {
        type: 'string',
        description: 'Tipo do bloco',
        enum: ['text', 'heading', 'bullet', 'number', 'toggle', 'code', 'quote', 'divider', 'image', 'video', 'embed', 'table', 'board', 'callout'],
      },
      block_content: {
        type: 'string',
        description: 'Conteudo do bloco',
      },
      block_position: {
        type: 'number',
        description: 'Posicao do bloco',
      },
      
      // Database parameters
      database_id: {
        type: 'string',
        description: 'ID da base de dados',
      },
      database_name: {
        type: 'string',
        description: 'Nome da base de dados',
      },
      database_schema: {
        type: 'object',
        description: 'Esquema da base de dados',
        additionalProperties: {
          type: 'object',
          properties: {
            type: { type: 'string' },
            name: { type: 'string' },
            options: { type: 'object' },
          },
        },
      },
      database_query: {
        type: 'object',
        description: 'Consulta para a base de dados',
        additionalProperties: true,
      },
      
      // Search parameters
      query: {
        type: 'string',
        description: 'Termo de busca',
      },
      notebook_filter: {
        type: 'string',
        description: 'Filtrar por notebook',
      },
      limit: {
        type: 'number',
        description: 'Limite de resultados',
        default: 10,
      },
      
      // Import parameters
      notion_token: {
        type: 'string',
        description: 'Token do Notion para importacao',
      },
      notion_page_id: {
        type: 'string',
        description: 'ID da pagina do Notion para importar',
      },
      
      // Export parameters
      export_format: {
        type: 'string',
        description: 'Formato de exportacao',
        enum: ['markdown', 'html', 'pdf', 'json'],
      },
      include_children: {
        type: 'boolean',
        description: 'Incluir paginas filho na exportacao',
        default: true,
      },
    },
    required: ['action'],
  },

  async execute(params) {
    const { action } = params;
    const openNotebookUrl = process.env.OPEN_NOTEBOOK_URL || 'http://localhost:3000';
    const apiKey = process.env.OPEN_NOTEBOOK_API_KEY;

    if (!apiKey && action !== 'health_check' && action !== 'get_stats') {
      return {
        error: 'OPEN_NOTEBOOK_API_KEY nao configurado no .env. Configure sua chave API do Open Notebook.',
        instructions: '1. Obtenha sua chave no painel do Open Notebook\n2. Adicione ao .env: OPEN_NOTEBOOK_API_KEY=sua_chave_aqui\n3. Configure OPEN_NOTEBOOK_URL se nao for localhost',
      };
    }

    try {
      let apiUrl = '';
      let method = 'GET';
      let payload = {};

      // Extrai parametros especificos
      const {
        notebook_id, notebook_name, notebook_icon, notebook_color,
        page_id, parent_id, page_title, page_content, page_template,
        block_id, block_type, block_content, block_position,
        database_id, database_name, database_schema, database_query,
        query, notebook_filter, limit = 10,
        notion_token, notion_page_id,
        export_format, include_children = true,
      } = params;

      switch (action) {
        // ==================== NOTEBOOKS ====================
        case 'create_notebook':
          apiUrl = `${openNotebookUrl}/api/v1/notebooks`;
          method = 'POST';
          payload = {
            name: notebook_name,
            icon: notebook_icon,
            color: notebook_color,
          };
          break;

        case 'update_notebook':
          if (!notebook_id) return { error: 'Informe notebook_id para atualizar.' };
          apiUrl = `${openNotebookUrl}/api/v1/notebooks/${notebook_id}`;
          method = 'PATCH';
          payload = {
            name: notebook_name,
            icon: notebook_icon,
            color: notebook_color,
          };
          break;

        case 'delete_notebook':
          if (!notebook_id) return { error: 'Informe notebook_id para remover.' };
          apiUrl = `${openNotebookUrl}/api/v1/notebooks/${notebook_id}`;
          method = 'DELETE';
          break;

        case 'list_notebooks':
          apiUrl = `${openNotebookUrl}/api/v1/notebooks`;
          break;

        case 'get_notebook':
          if (!notebook_id) return { error: 'Informe notebook_id.' };
          apiUrl = `${openNotebookUrl}/api/v1/notebooks/${notebook_id}`;
          break;

        // ==================== PAGES ====================
        case 'create_page':
          if (!page_title) return { error: 'Informe page_title para criar pagina.' };
          apiUrl = `${openNotebookUrl}/api/v1/pages`;
          method = 'POST';
          payload = {
            title: page_title,
            content: page_content,
            parent_id: parent_id,
            notebook_id: notebook_id,
            template: page_template,
          };
          break;

        case 'update_page':
          if (!page_id) return { error: 'Informe page_id para atualizar.' };
          apiUrl = `${openNotebookUrl}/api/v1/pages/${page_id}`;
          method = 'PATCH';
          payload = {
            title: page_title,
            content: page_content,
            template: page_template,
          };
          break;

        case 'delete_page':
          if (!page_id) return { error: 'Informe page_id para remover.' };
          apiUrl = `${openNotebookUrl}/api/v1/pages/${page_id}`;
          method = 'DELETE';
          break;

        case 'list_pages':
          apiUrl = `${openNotebookUrl}/api/v1/pages`;
          if (notebook_id) {
            apiUrl += `?notebook_id=${notebook_id}`;
          }
          if (parent_id) {
            apiUrl += `${notebook_id ? '&' : '?'}parent_id=${parent_id}`;
          }
          if (limit) {
            apiUrl += `${apiUrl.includes('?') ? '&' : '?'}limit=${limit}`;
          }
          break;

        case 'get_page':
          if (!page_id) return { error: 'Informe page_id.' };
          apiUrl = `${openNotebookUrl}/api/v1/pages/${page_id}`;
          break;

        case 'search_pages':
          if (!query) return { error: 'Informe query para busca.' };
          apiUrl = `${openNotebookUrl}/api/v1/pages/search?q=${encodeURIComponent(query)}`;
          if (notebook_id) apiUrl += `&notebook_id=${notebook_id}`;
          if (limit) apiUrl += `&limit=${limit}`;
          break;

        // ==================== BLOCKS ====================
        case 'create_block':
          if (!page_id || !block_type) return { error: 'Informe page_id e block_type.' };
          apiUrl = `${openNotebookUrl}/api/v1/blocks`;
          method = 'POST';
          payload = {
            page_id,
            type: block_type,
            content: block_content,
            position: block_position,
          };
          break;

        case 'update_block':
          if (!block_id) return { error: 'Informe block_id para atualizar.' };
          apiUrl = `${openNotebookUrl}/api/v1/blocks/${block_id}`;
          method = 'PATCH';
          payload = {
            type: block_type,
            content: block_content,
            position: block_position,
          };
          break;

        case 'delete_block':
          if (!block_id) return { error: 'Informe block_id para remover.' };
          apiUrl = `${openNotebookUrl}/api/v1/blocks/${block_id}`;
          method = 'DELETE';
          break;

        case 'list_blocks':
          if (!page_id) return { error: 'Informe page_id.' };
          apiUrl = `${openNotebookUrl}/api/v1/blocks?page_id=${page_id}`;
          break;

        // ==================== DATABASE ====================
        case 'create_database':
          if (!database_name) return { error: 'Informe database_name.' };
          apiUrl = `${openNotebookUrl}/api/v1/databases`;
          method = 'POST';
          payload = {
            name: database_name,
            schema: database_schema || {},
            page_id,
          };
          break;

        case 'update_database':
          if (!database_id) return { error: 'Informe database_id.' };
          apiUrl = `${openNotebookUrl}/api/v1/databases/${database_id}`;
          method = 'PATCH';
          payload = {
            name: database_name,
            schema: database_schema,
          };
          break;

        case 'query_database':
          if (!database_id) return { error: 'Informe database_id.' };
          apiUrl = `${openNotebookUrl}/api/v1/databases/${database_id}/query`;
          method = 'POST';
          payload = database_query || {};
          break;

        // ==================== IMPORT/EXPORT ====================
        case 'import_notion':
          if (!notion_token || !notion_page_id) {
            return { error: 'Informe notion_token e notion_page_id para importacao.' };
          }
          apiUrl = `${openNotebookUrl}/api/v1/import/notion`;
          method = 'POST';
          payload = {
            notion_token,
            notion_page_id,
            parent_id,
            notebook_id,
          };
          break;

        case 'export_markdown':
          if (!page_id) return { error: 'Informe page_id para exportar.' };
          apiUrl = `${openNotebookUrl}/api/v1/export/${page_id}?format=markdown`;
          if (include_children) apiUrl += '&include_children=true';
          break;

        case 'export_pdf':
          if (!page_id) return { error: 'Informe page_id para exportar.' };
          apiUrl = `${openNotebookUrl}/api/v1/export/${page_id}?format=pdf`;
          if (include_children) apiUrl += '&include_children=true';
          break;

        // ==================== UTILITIES ====================
        case 'search':
          if (!query) return { error: 'Informe query para busca.' };
          apiUrl = `${openNotebookUrl}/api/v1/search?q=${encodeURIComponent(query)}`;
          if (notebook_filter) apiUrl += `&notebook=${notebook_filter}`;
          if (limit) apiUrl += `&limit=${limit}`;
          break;

        case 'get_stats':
          apiUrl = `${openNotebookUrl}/api/v1/stats`;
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
        let errorMsg = `Erro na API do Open Notebook: ${response.status}`;
        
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
      return formatOpenNotebookResponse(action, data);

    } catch (err) {
      return {
        error: `Nao foi possivel executar acao no Open Notebook: ${err.message}`,
        action,
        url: process.env.OPEN_NOTEBOOK_URL,
        instructions: '1. Inicie o Open Notebook: npm run start\n2. Configure no .env: OPEN_NOTEBOOK_URL=http://localhost:3000\n3. Obtenha OPEN_NOTEBOOK_API_KEY no painel de administracao',
      };
    }
  },
};

/**
 * Formata a resposta com base na acao
 */
function formatOpenNotebookResponse(action, data) {
  const defaultResponse = { success: true, data };

  // Notebooks
  if (action.includes('notebook')) {
    switch (action) {
      case 'create_notebook':
        return {
          ...defaultResponse,
          notebook: data,
          message: 'Notebook criado com sucesso!',
        };
      case 'update_notebook':
        return {
          ...defaultResponse,
          notebook: data,
          message: 'Notebook atualizado com sucesso!',
        };
      case 'delete_notebook':
        return {
          ...defaultResponse,
          message: 'Notebook removido com sucesso!',
        };
      case 'list_notebooks':
        return {
          ...defaultResponse,
          notebooks: data.notebooks || data,
          count: data.count || data.length || 0,
        };
      case 'get_notebook':
        return {
          ...defaultResponse,
          notebook: data,
        };
    }
  }

  // Pages
  if (action.includes('page')) {
    switch (action) {
      case 'create_page':
        return {
          ...defaultResponse,
          page: data,
          message: 'Pagina criada com sucesso!',
        };
      case 'update_page':
        return {
          ...defaultResponse,
          page: data,
          message: 'Pagina atualizada com sucesso!',
        };
      case 'delete_page':
        return {
          ...defaultResponse,
          message: 'Pagina removida com sucesso!',
        };
      case 'list_pages':
      case 'search_pages':
        return {
          ...defaultResponse,
          pages: data.pages || data,
          count: data.count || data.length || 0,
        };
      case 'get_page':
        return {
          ...defaultResponse,
          page: data,
        };
    }
  }

  // Blocks
  if (action.includes('block')) {
    switch (action) {
      case 'create_block':
        return {
          ...defaultResponse,
          block: data,
          message: 'Bloco criado com sucesso!',
        };
      case 'update_block':
        return {
          ...defaultResponse,
          block: data,
          message: 'Bloco atualizado com sucesso!',
        };
      case 'delete_block':
        return {
          ...defaultResponse,
          message: 'Bloco removido com sucesso!',
        };
      case 'list_blocks':
        return {
          ...defaultResponse,
          blocks: data.blocks || data,
          count: data.count || data.length || 0,
        };
    }
  }

  // Database
  if (action.includes('database')) {
    switch (action) {
      case 'create_database':
        return {
          ...defaultResponse,
          database: data,
          message: 'Base de dados criada com sucesso!',
        };
      case 'update_database':
        return {
          ...defaultResponse,
          database: data,
          message: 'Base de dados atualizada com sucesso!',
        };
      case 'query_database':
        return {
          ...defaultResponse,
          results: data.results || data,
          count: data.count || data.length || 0,
        };
    }
  }

  // Import/Export
  switch (action) {
    case 'import_notion':
      return {
        ...defaultResponse,
        message: 'Importacao do Notion iniciada!',
        import_id: data.import_id,
        status: data.status,
      };
    case 'export_markdown':
    case 'export_pdf':
      return {
        ...defaultResponse,
        download_url: data.url || data.download_url,
        message: `Exportacao concluida! Baixe o arquivo em: ${data.url || data.download_url}`,
      };
  }

  // Utilities
  switch (action) {
    case 'search':
      return {
        ...defaultResponse,
        results: data.results || data,
        count: data.count || data.length || 0,
      };
    case 'get_stats':
      return {
        ...defaultResponse,
        stats: data,
        message: 'Estatisticas carregadas com sucesso!',
      };
    default:
      return defaultResponse;
  }
}
