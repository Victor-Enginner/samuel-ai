/**
 * Tool: browser_search
 * Pesquisa algo no navegador (Google ou DuckDuckGo)
 */

import { exec } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);

// Sites que o usuário pode pesquisar diretamente
const SITE_SHORTCUTS = {
  'youtube': 'https://www.youtube.com/results?search_query=',
  'google': 'https://www.google.com/search?q=',
  'ifood': 'https://www.ifood.com.br/delivery?q=',
  'mercado livre': 'https://lista.mercadolivre.com.br/',
  'mercadolivre': 'https://lista.mercadolivre.com.br/',
  'amazon': 'https://www.amazon.com.br/s?k=',
  'linkedin': 'https://www.linkedin.com/search/results/all/?keywords=',
  'twitter': 'https://twitter.com/search?q=',
  'x': 'https://x.com/search?q=',
  'github': 'https://github.com/search?q=',
};

export default {
  name: 'browser_search',
  description: 'Pesquisa algo no navegador. Pode especificar o site (youtube, google, ifood, etc.)',
  parameters: {
    type: 'object',
    properties: {
      query: {
        type: 'string',
        description: 'Texto para pesquisar',
      },
      site: {
        type: 'string',
        description: 'Site para pesquisar (opcional). Ex: youtube, google, ifood, mercadolivre',
      },
    },
    required: ['query'],
  },

  async execute({ query, site = 'google' }) {
    if (!query) return { error: 'Nenhuma pesquisa fornecida.' };

    const siteLower = (site || 'google').toLowerCase();
    const baseUrl = SITE_SHORTCUTS[siteLower] || SITE_SHORTCUTS['google'];
    const searchUrl = `${baseUrl}${encodeURIComponent(query)}`;

    try {
      await execAsync(`start "" "${searchUrl}"`, { shell: true });
      return { success: true, message: `Pesquisei "${query}" no ${site}.` };
    } catch (err) {
      return { error: `Não foi possível pesquisar: ${err.message}` };
    }
  },
};
