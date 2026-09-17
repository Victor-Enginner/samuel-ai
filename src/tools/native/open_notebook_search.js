/**
 * Tool: open_notebook_search
 * Pesquisa e analisa conteúdo no Open Notebook
 * 
 * Open Notebook é uma alternativa open-source ao NotebookLM do Google
 * Site: https://www.open-notebook.ai/
 * GitHub: https://github.com/lfnovo/open-notebook
 * 
 * Requisitos:
 * - Open Notebook deve estar rodando (local ou remoto)
 * - Configure OPEN_NOTEBOOK_URL no .env (ex: http://localhost:3001)
 * - Configure OPEN_NOTEBOOK_API_KEY se usar autenticação
 */

import fetch from 'node-fetch';
import { readFileSync } from 'fs';
import { existsSync } from 'fs';

export default {
  name: 'open_notebook_search',
  description: 'Pesquisa e analisa conteúdo armazenado no Open Notebook. Permite fazer perguntas baseadas em seus documentos, PDFs, vídeos e outros materiais de pesquisa.',
  parameters: {
    type: 'object',
    properties: {
      query: {
        type: 'string',
        description: 'Pergunta ou consulta a ser respondida com base nos seus materiais',
      },
      collection_id: {
        type: 'string',
        description: 'ID da coleção específica para pesquisar (opcional)',
      },
      file_path: {
        type: 'string',
        description: 'Caminho do arquivo local para ingressar e analisar (opcional)',
      },
      file_url: {
        type: 'string',
        description: 'URL de um arquivo para ingressar e analisar (opcional)',
      },
      mode: {
        type: 'string',
        description: 'Modo de interação',
        enum: ['chat', 'ask', 'analyze'],
        default: 'chat',
      },
      context: {
        type: 'string',
        description: 'Contexto adicional para a pesquisa',
      },
    },
    required: ['query'],
  },

  async execute({ query, collection_id, file_path, file_url, mode = 'chat', context }) {
    const openNotebookUrl = process.env.OPEN_NOTEBOOK_URL || 'http://localhost:3001';
    const apiKey = process.env.OPEN_NOTEBOOK_API_KEY;

    try {
      // Se foi fornecido um arquivo local, tentamos ingressá-lo primeiro
      if (file_path && existsSync(file_path)) {
        try {
          const fileContent = readFileSync(file_path, 'utf8');
          
          // Verificar tipo do arquivo
          const fileExt = file_path.split('.').pop().toLowerCase();
          const supportedTypes = ['txt', 'md', 'csv', 'json', 'xml', 'html'];
          
          if (supportedTypes.includes(fileExt)) {
            // Ingressar arquivo via API
            await ingestFile(openNotebookUrl, apiKey, fileContent, file_path, fileExt);
          } else {
            console.warn(`Tipo de arquivo não suportado para ingresso automático: ${fileExt}`);
          }
        } catch (err) {
          console.warn(`Não foi possível ingressar arquivo local: ${err.message}`);
        }
      }

      // Montar a URL da API
      let apiUrl = `${openNotebookUrl}/api/v1/chat`;
      
      if (mode === 'ask') {
        apiUrl = `${openNotebookUrl}/api/v1/ask`;
      } else if (collection_id) {
        apiUrl = `${openNotebookUrl}/api/v1/collections/${collection_id}/chat`;
      }

      // Montar o payload
      const payload = {
        query,
        mode,
      };

      if (context) {
        payload.context = context;
      }

      if (file_url) {
        payload.file_url = file_url;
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

      // Extrair a resposta
      const responseText = data.response || data.answer || data.message || data.text || '';
      const sources = data.sources || data.references || [];

      return {
        success: true,
        response: responseText,
        sources,
        collection_id: data.collection_id || collection_id,
        metadata: {
          tokens_used: data.tokens_used,
          time: data.time,
          model: data.model,
        },
      };

    } catch (err) {
      return {
        error: `Não foi possível executar a pesquisa no Open Notebook: ${err.message}`,
        url: process.env.OPEN_NOTEBOOK_URL,
        instructions: '1. Inicie o Open Notebook
2. Configure no .env: OPEN_NOTEBOOK_URL=http://localhost:3001
3. Opcional: OPEN_NOTEBOOK_API_KEY=sua_chave',
      };
    }
  },
};

/**
 * Função para ingressar um arquivo no Open Notebook
 */
async function ingestFile(baseUrl, apiKey, content, filePath, fileType) {
  const apiUrl = `${baseUrl}/api/v1/ingest`;
  
  const payload = {
    content,
    file_name: filePath.split('/').pop(),
    file_type,
    source: 'samuel_ai',
  };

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
    throw new Error(`Falha ao ingressar arquivo: ${response.status} - ${errorText}`);
  }

  return await response.json();
}
