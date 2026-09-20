/**
 * Tool: archify
 * Integracao com Archify para gerenciamento de conhecimento e documentos
 * 
 * Archify e uma plataforma para organizacao, indexacao e busca de conhecimento
 * Site: https://github.com/tt-a1i/archify
 * 
 * Requisitos:
 * - Configure ARCHIFY_URL no .env (ex: http://localhost:8000)
 * - Configure ARCHIFY_API_KEY para autenticacao
 */

import fetch from 'node-fetch';

export default {
  name: 'archify',
  description: 'Gerencia documentos, conhecimento e busca semantica usando Archify. Permite indexar documentos, buscar informacoes e criar bases de conhecimento.',
  parameters: {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        description: 'Acao a ser executada',
        enum: [
          'index_document',      // Indexar um documento
          'index_text',          // Indexar texto direto
          'search',              // Buscar no indice
          'semantic_search',     // Busca semantica
          'create_collection',   // Criar uma colecao
          'update_collection',   // Atualizar uma colecao
          'delete_collection',   // Remover uma colecao
          'list_collections',    // Listar colecoes
          'get_document',        // Obter um documento
          'list_documents',      // Listar documentos
          'delete_document',     // Remover um documento
          'get_stats',           // Obter estatisticas do indice
          'health_check',        // Verificar se o servico esta funcionando
        ],
        required: true,
      },
      
      // Document parameters
      document_id: {
        type: 'string',
        description: 'ID do documento',
      },
      document_title: {
        type: 'string',
        description: 'Titulo do documento',
      },
      document_content: {
        type: 'string',
        description: 'Conteudo do documento ou texto para indexar',
      },
      document_url: {
        type: 'string',
        description: 'URL do documento',
      },
      
      // Collection parameters
      collection_id: {
        type: 'string',
        description: 'ID da colecao',
      },
      collection_name: {
        type: 'string',
        description: 'Nome da colecao',
      },
      collection_description: {
        type: 'string',
        description: 'Descricao da colecao',
      },
      
      // Search parameters
      query: {
        type: 'string',
        description: 'Termo de busca',
      },
      search_collection: {
        type: 'string',
        description: 'ID ou nome da colecao para buscar',
      },
      
      // Indexing parameters
      metadata: {
        type: 'object',
        description: 'Metadados do documento',
        additionalProperties: true,
      },
      tags: {
        type: 'array',
        description: 'Tags para o documento',
        items: { type: 'string' },
      },
      
      // Search options
      limit: {
        type: 'number',
        description: 'Limite de resultados',
        default: 10,
      },
      include_metadata: {
        type: 'boolean',
        description: 'Incluir metadados nos resultados',
        default: true,
      },
      
      // Similarity threshold
      similarity_threshold: {
        type: 'number',
        description: 'Limiar de similaridade (0-1)',
        default: 0.7,
        minimum: 0,
        maximum: 1,
      },
    },
    required: ['action'],
  },

  async execute(params) {
    const { action } = params;
    const archifyUrl = process.env.ARCHIFY_URL || 'http://localhost:8000';
    const apiKey = process.env.ARCHIFY_API_KEY;

    if (!apiKey && action !== 'health_check' && action !== 'get_stats') {
      return {
        error: 'ARCHIFY_API_KEY nao configurado no .env. Configure sua chave API do Archify.',
        instructions: '1. Obtenha sua chave no painel do Archify\n2. Adicione ao .env: ARCHIFY_API_KEY=sua_chave_aqui\n3. Configure ARCHIFY_URL se nao for localhost',
      };
    }

    try {
      let apiUrl = '';
      let method = 'GET';
      let payload = {};

      // Extrai parametros especificos
      const {
        document_id, document_title, document_content, document_url,
        collection_id, collection_name, collection_description,
        query, search_collection,
        metadata, tags,
        limit = 10, include_metadata = true, similarity_threshold = 0.7,
      } = params;

      switch (action) {
        case 'index_document':
          if (!document_content && !document_url) return { error: 'Informe document_content ou document_url.' };
          apiUrl = `${archifyUrl}/api/v1/documents`;
          method = 'POST';
          payload = {
            title: document_title,
            content: document_content,
            url: document_url,
            collection_id,
            metadata: metadata || {},
            tags: tags || [],
          };
          break;

        case 'index_text':
          if (!document_content) return { error: 'Informe document_content.' };
          apiUrl = `${archifyUrl}/api/v1/index`;
          method = 'POST';
          payload = {
            title: document_title,
            content: document_content,
            collection_id,
            metadata: metadata || {},
            tags: tags || [],
          };
          break;

        case 'search':
          if (!query) return { error: 'Informe query para busca.' };
          apiUrl = `${archifyUrl}/api/v1/search`;
          method = 'POST';
          payload = {
            query,
            collection_id: search_collection,
            limit,
            include_metadata,
          };
          break;

        case 'semantic_search':
          if (!query) return { error: 'Informe query para busca semantica.' };
          apiUrl = `${archifyUrl}/api/v1/semantic/search`;
          method = 'POST';
          payload = {
            query,
            collection_id: search_collection,
            limit,
            threshold: similarity_threshold,
          };
          break;

        case 'create_collection':
          if (!collection_name) return { error: 'Informe collection_name.' };
          apiUrl = `${archifyUrl}/api/v1/collections`;
          method = 'POST';
          payload = {
            name: collection_name,
            description: collection_description,
          };
          break;

        case 'update_collection':
          if (!collection_id) return { error: 'Informe collection_id.' };
          apiUrl = `${archifyUrl}/api/v1/collections/${collection_id}`;
          method = 'PATCH';
          payload = {
            name: collection_name,
            description: collection_description,
          };
          break;

        case 'delete_collection':
          if (!collection_id) return { error: 'Informe collection_id.' };
          apiUrl = `${archifyUrl}/api/v1/collections/${collection_id}`;
          method = 'DELETE';
          break;

        case 'list_collections':
          apiUrl = `${archifyUrl}/api/v1/collections`;
          if (limit) apiUrl += `?limit=${limit}`;
          break;

        case 'get_document':
          if (!document_id) return { error: 'Informe document_id.' };
          apiUrl = `${archifyUrl}/api/v1/documents/${document_id}`;
          break;

        case 'list_documents':
          apiUrl = `${archifyUrl}/api/v1/documents`;
          if (collection_id) apiUrl += `?collection_id=${collection_id}`;
          if (limit) apiUrl += `${apiUrl.includes('?') ? '&' : '?'}limit=${limit}`;
          break;

        case 'delete_document':
          if (!document_id) return { error: 'Informe document_id.' };
          apiUrl = `${archifyUrl}/api/v1/documents/${document_id}`;
          method = 'DELETE';
          break;

        case 'get_stats':
          apiUrl = `${archifyUrl}/api/v1/stats`;
          if (collection_id) apiUrl += `?collection_id=${collection_id}`;
          break;

        case 'health_check':
          apiUrl = `${archifyUrl}/health`;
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
        let errorMsg = `Erro na API do Archify: ${response.status}`;
        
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

      return formatArchifyResponse(action, data);

    } catch (err) {
      return {
        error: `Nao foi possivel executar acao no Archify: ${err.message}`,
        action,
        url: process.env.ARCHIFY_URL,
        instructions: '1. Inicie o Archify\n2. Configure no .env: ARCHIFY_URL=http://localhost:8000\n3. Obtenha ARCHIFY_API_KEY no painel',
      };
    }
  },
};

function formatArchifyResponse(action, data) {
  const defaultResponse = { success: true, data };

  switch (action) {
    case 'index_document':
    case 'index_text':
      return { ...defaultResponse, document_id: data.id, message: 'Documento indexado com sucesso!' };
    case 'search':
    case 'semantic_search':
      return { ...defaultResponse, results: data.results || [], count: data.count || 0, message: 'Busca concluida!' };
    case 'create_collection':
      return { ...defaultResponse, collection: data, message: 'Colecao criada com sucesso!' };
    case 'update_collection':
      return { ...defaultResponse, collection: data, message: 'Colecao atualizada com sucesso!' };
    case 'delete_collection':
      return { ...defaultResponse, message: 'Colecao removida com sucesso!' };
    case 'list_collections':
      return { ...defaultResponse, collections: data.collections || data, count: data.count || data.length || 0 };
    case 'get_document':
      return { ...defaultResponse, document: data, message: 'Documento obtido com sucesso!' };
    case 'list_documents':
      return { ...defaultResponse, documents: data.documents || data, count: data.count || data.length || 0 };
    case 'delete_document':
      return { ...defaultResponse, message: 'Documento removido com sucesso!' };
    case 'get_stats':
      return { ...defaultResponse, stats: data, message: 'Estatisticas obtidas com sucesso!' };
    case 'health_check':
      return { ...defaultResponse, status: data.status, version: data.version, message: 'Archify esta funcionando.' };
    default:
      return defaultResponse;
  }
}
