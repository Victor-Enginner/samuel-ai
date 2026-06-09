/**
 * Tool: web_search
 * Busca na web via DuckDuckGo (sem API key, gratuito)
 */

export default {
  name: 'web_search',
  description: 'Busca informações na internet usando DuckDuckGo. Retorna um resumo dos resultados.',
  parameters: {
    type: 'object',
    properties: {
      query: {
        type: 'string',
        description: 'O que pesquisar na internet',
      },
    },
    required: ['query'],
  },

  async execute({ query }) {
    if (!query) return { error: 'Forneça o que deseja pesquisar.' };

    try {
      // DuckDuckGo Instant Answer API (gratuita, sem key)
      const url = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`;

      const response = await fetch(url, {
        headers: { 'User-Agent': 'Samuel-AI/1.0' },
        signal: AbortSignal.timeout(10000),
      });

      if (!response.ok) throw new Error(`HTTP ${response.status}`);

      const data = await response.json();

      const results = {
        query,
        abstract: data.AbstractText || null,
        abstract_source: data.AbstractSource || null,
        answer: data.Answer || null,
        related: (data.RelatedTopics || [])
          .slice(0, 5)
          .filter(t => t.Text)
          .map(t => t.Text),
      };

      if (!results.abstract && !results.answer && results.related.length === 0) {
        return {
          query,
          message: `Não encontrei resultado direto para "${query}". Tente pesquisar no navegador.`,
          suggestion: `browser_search:${query}`,
        };
      }

      return results;
    } catch (err) {
      return { error: `Erro na busca: ${err.message}` };
    }
  },
};
