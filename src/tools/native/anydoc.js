/**
 * Tool: anydoc
 * Extracao de dados de documentos usando Firecrawl Anydoc
 * 
 * Anydoc e uma ferramenta para extrair texto e dados de diversos formatos de documentos
 * Site: https://github.com/firecrawl/anydoc
 * 
 * Requisitos:
 * - Configure ANYDOC_URL no .env (ex: http://localhost:3000)
 * - Configure ANYDOC_API_KEY para autenticacao
 */

import fetch from 'node-fetch';
import { readFileSync } from 'fs';
import { join } from 'path';

export default {
  name: 'anydoc',
  description: 'Extrai texto e dados de documentos (PDF, DOCX, PPTX, XLSX, etc.) usando Firecrawl Anydoc. Suporta upload de arquivos, extracao de texto, analise de estrutura e mais.',
  parameters: {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        description: 'Acao a ser executada',
        enum: [
          'extract_text',        // Extrair texto de um documento
          'extract_data',        // Extrair dados estruturados (tabelas, etc.)
          'upload_file',         // Upload de um arquivo para processamento
          'analyze_document',    // Analisar estrutura do documento
          'search_content',      // Buscar conteudo em documentos
          'list_documents',      // Listar documentos processados
          'delete_document',     // Remover um documento
          'health_check',        // Verificar se o servico esta funcionando
        ],
        required: true,
      },
      
      // Document parameters
      document_id: {
        type: 'string',
        description: 'ID do documento',
      },
      file_path: {
        type: 'string',
        description: 'Caminho do arquivo local para processar',
      },
      file_url: {
        type: 'string',
        description: 'URL do arquivo para processar',
      },
      document_name: {
        type: 'string',
        description: 'Nome do documento',
      },
      
      // Extraction parameters
      extract_tables: {
        type: 'boolean',
        description: 'Extrair tabelas do documento',
        default: true,
      },
      extract_images: {
        type: 'boolean',
        description: 'Extrair imagens do documento',
        default: false,
      },
      extract_metadata: {
        type: 'boolean',
        description: 'Extrair metadados do documento',
        default: true,
      },
      
      // Search parameters
      query: {
        type: 'string',
        description: 'Termo de busca no documento',
      },
      
      // Output format
      output_format: {
        type: 'string',
        description: 'Formato de saida',
        enum: ['text', 'json', 'markdown', 'html'],
        default: 'json',
      },
      
      // Pagination
      page_number: {
        type: 'number',
        description: 'Numero da pagina para extrair (para PDFs)',
        default: 1,
      },
      
      // Filter parameters
      limit: {
        type: 'number',
        description: 'Limite de resultados',
        default: 10,
      },
      
      // Document type hint
      document_type: {
        type: 'string',
        description: 'Tipo do documento (para ajudar no processamento)',
        enum: ['pdf', 'docx', 'pptx', 'xlsx', 'txt', 'html', 'auto'],
        default: 'auto',
      },
    },
    required: ['action'],
  },

  async execute(params) {
    const { action } = params;
    const anydocUrl = process.env.ANYDOC_URL || 'http://localhost:3000';
    const apiKey = process.env.ANYDOC_API_KEY;

    if (!apiKey && action !== 'health_check') {
      return {
        error: 'ANYDOC_API_KEY nao configurado no .env. Configure sua chave API do Anydoc.',
        instructions: '1. Obtenha sua chave no painel do Anydoc\n2. Adicione ao .env: ANYDOC_API_KEY=sua_chave_aqui\n3. Configure ANYDOC_URL se nao for localhost',
      };
    }

    try {
      let apiUrl = '';
      let method = 'GET';
      let payload = {};
      let fileData = null;

      // Extrai parametros especificos
      const {
        document_id, file_path, file_url, document_name,
        extract_tables = true, extract_images = false, extract_metadata = true,
        query, output_format = 'json', page_number = 1,
        limit = 10, document_type = 'auto',
      } = params;

      switch (action) {
        case 'extract_text':
          if (!file_path && !file_url && !document_id) {
            return { error: 'Informe file_path, file_url ou document_id para extracao.' };
          }
          
          apiUrl = `${anydocUrl}/api/v1/extract/text`;
          method = 'POST';
          
          if (file_path) {
            // Ler arquivo local
            const fullPath = join(process.cwd(), file_path);
            fileData = readFileSync(fullPath);
            
            const formData = new FormData();
            formData.append('file', new Blob([fileData]), document_name || file_path);
            formData.append('extract_metadata', String(extract_metadata));
            formData.append('document_type', document_type);
            
            const response = await fetch(apiUrl, {
              method: 'POST',
              headers: {
                'Authorization': `Bearer ${apiKey}`,
                'User-Agent': 'SamuelAI/1.0',
              },
              body: formData,
            });
            
            if (!response.ok) {
              const errorText = await response.text();
              return { error: `Erro na API do Anydoc: ${response.status} - ${errorText}` };
            }
            
            const data = await response.json();
            return { success: true, text: data.text, metadata: data.metadata, message: 'Texto extraido com sucesso!' };
          } else {
            payload = { file_url, extract_metadata, document_type };
          }
          break;

        case 'extract_data':
          if (!file_path && !file_url && !document_id) {
            return { error: 'Informe file_path, file_url ou document_id.' };
          }
          apiUrl = `${anydocUrl}/api/v1/extract/data`;
          method = 'POST';
          payload = {
            file_url,
            file_path,
            document_id,
            extract_tables,
            extract_images,
            extract_metadata,
            document_type,
          };
          break;

        case 'upload_file':
          if (!file_path) return { error: 'Informe file_path para upload.' };
          
          const fullPath = join(process.cwd(), file_path);
          fileData = readFileSync(fullPath);
          
          const formData = new FormData();
          formData.append('file', new Blob([fileData]), document_name || file_path);
          formData.append('document_type', document_type);
          
          const response = await fetch(`${anydocUrl}/api/v1/upload`, {
            method: 'POST',
            headers: {
              'Authorization': `Bearer ${apiKey}`,
              'User-Agent': 'SamuelAI/1.0',
            },
            body: formData,
          });
          
          if (!response.ok) {
            const errorText = await response.text();
            return { error: `Erro no upload: ${response.status} - ${errorText}` };
          }
          
          const data = await response.json();
          return { success: true, document_id: data.id, message: 'Arquivo enviado com sucesso!' };

        case 'analyze_document':
          if (!document_id) return { error: 'Informe document_id.' };
          apiUrl = `${anydocUrl}/api/v1/analyze/${document_id}`;
          break;

        case 'search_content':
          if (!query) return { error: 'Informe query para busca.' };
          apiUrl = `${anydocUrl}/api/v1/search?q=${encodeURIComponent(query)}`;
          if (document_id) apiUrl += `&document_id=${document_id}`;
          if (limit) apiUrl += `&limit=${limit}`;
          break;

        case 'list_documents':
          apiUrl = `${anydocUrl}/api/v1/documents`;
          if (limit) apiUrl += `?limit=${limit}`;
          break;

        case 'delete_document':
          if (!document_id) return { error: 'Informe document_id para remover.' };
          apiUrl = `${anydocUrl}/api/v1/documents/${document_id}`;
          method = 'DELETE';
          break;

        case 'health_check':
          apiUrl = `${anydocUrl}/health`;
          break;

        default:
          return { error: `Acao desconhecida: ${action}` };
      }

      // Para casos sem file upload direto
      if (!fileData) {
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
          let errorMsg = `Erro na API do Anydoc: ${response.status}`;
          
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
        return formatAnydocResponse(action, data);
      }

    } catch (err) {
      return {
        error: `Nao foi possivel executar acao no Anydoc: ${err.message}`,
        action,
        url: process.env.ANYDOC_URL,
        instructions: '1. Inicie o Anydoc\n2. Configure no .env: ANYDOC_URL=http://localhost:3000\n3. Obtenha ANYDOC_API_KEY no painel',
      };
    }
  },
};

function formatAnydocResponse(action, data) {
  const defaultResponse = { success: true, data };

  switch (action) {
    case 'extract_text':
      return { ...defaultResponse, text: data.text, metadata: data.metadata, message: 'Texto extraido com sucesso!' };
    case 'extract_data':
      return { ...defaultResponse, data: data.extracted_data, tables: data.tables, images: data.images, message: 'Dados extraidos com sucesso!' };
    case 'upload_file':
      return { ...defaultResponse, document_id: data.id, message: 'Arquivo enviado com sucesso!' };
    case 'analyze_document':
      return { ...defaultResponse, structure: data.structure, pages: data.pages, message: 'Documento analisado com sucesso!' };
    case 'search_content':
      return { ...defaultResponse, results: data.results || [], count: data.count || 0, message: 'Busca concluida!' };
    case 'list_documents':
      return { ...defaultResponse, documents: data.documents || data, count: data.count || data.length || 0 };
    case 'delete_document':
      return { ...defaultResponse, message: 'Documento removido com sucesso!' };
    case 'health_check':
      return { ...defaultResponse, status: data.status, version: data.version, message: 'Anydoc esta funcionando.' };
    default:
      return defaultResponse;
  }
}
