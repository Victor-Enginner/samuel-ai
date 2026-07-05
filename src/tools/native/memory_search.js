/**
 * memory_search — Busca semântica no histórico de conversas
 * Samuel pode buscar conversas passadas pelo SIGNIFICADO, não pela palavra exata.
 */
import { semanticSearch } from '../../memory/semantic.js';

export default {
  name: 'memory_search',
  description: 'Busca semanticamente no histórico de conversas passadas. Use quando o usuário perguntar sobre algo que já foi discutido antes, ou pedir para lembrar de algo específico. A busca é por significado, não palavra exata.',
  parameters: {
    type: 'object',
    properties: {
      query: {
        type: 'string',
        description: 'O que buscar no histórico (ex: "projeto de finanças", "receita de bolo", "problema com o computador")',
      },
      colecao: {
        type: 'string',
        enum: ['conversations', 'facts', 'documents'],
        description: 'Onde buscar: conversations=conversas, facts=fatos aprendidos, documents=documentos indexados',
      },
      quantidade: {
        type: 'number',
        description: 'Número de resultados a retornar (padrão: 3)',
      },
    },
    required: ['query'],
  },

  async execute({ query, colecao = 'conversations', quantidade = 3 }) {
    const hits = await semanticSearch(colecao, query, quantidade);

    if (!hits.length) {
      return { success: true, found: 0, message: 'Nenhuma conversa relevante encontrada no histórico.' };
    }

    return {
      success: true,
      found: hits.length,
      results: hits.map((h, i) => ({
        relevancia: `${Math.round(h.score * 100)}%`,
        conteudo: h.text.slice(0, 500),
        quando: h.meta?.ts ? new Date(h.meta.ts).toLocaleString('pt-BR') : 'desconhecido',
      })),
    };
  },
};
