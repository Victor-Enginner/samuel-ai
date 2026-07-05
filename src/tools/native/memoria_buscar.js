/**
 * Tool: memoria_buscar
 * Busca na memória EPISÓDICA do Samuel — o que ACONTECEU em conversas passadas
 * (decisões, combinados, pedidos), por significado + recência.
 *
 * Diferente de:
 *   - facts (memória semântica: nome, preferências — fatos atemporais)
 *   - history (log cru da sessão atual)
 */

import { episodes } from '../../memory/index.js';

export default {
  name: 'memoria_buscar',
  description: 'Busca na memória episódica — o que ACONTECEU em conversas passadas (o que foi combinado, decidido ou pedido), por significado e recência. Use quando o usuário se referir ao passado: "o que combinamos", "lembra quando", "o que a gente decidiu sobre X", "retoma aquele assunto". Para fatos permanentes (nome, preferências) o contexto já traz; aqui é para EVENTOS passados.',
  parameters: {
    type: 'object',
    properties: {
      query: {
        type: 'string',
        description: 'O que relembrar (ex: "o que decidimos sobre o show de sábado", "o pedido da rota de login")',
      },
      quantidade: {
        type: 'number',
        description: 'Quantos episódios retornar (padrão: 5)',
      },
    },
    required: ['query'],
  },

  async execute({ query, quantidade = 5 }) {
    if (!query || !String(query).trim()) {
      return { error: 'Forneça o que deseja relembrar.' };
    }

    const hits = await episodes.semanticSearch(query, quantidade);

    if (!hits.length) {
      return { success: true, encontrados: 0, mensagem: 'Não encontrei nada parecido na memória episódica.' };
    }

    return {
      success: true,
      encontrados: hits.length,
      episodios: hits.map(h => ({
        quando: h.timestamp ? new Date(Number(h.timestamp) * 1000).toLocaleString('pt-BR') : '—',
        resumo: h.summary,
        relevancia: typeof h.score === 'number' ? `${Math.round(h.score * 100)}%` : undefined,
      })),
    };
  },
};
