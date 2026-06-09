/**
 * Tool: browser_open
 * Abre uma URL no navegador padrão
 */

import { exec } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);

export default {
  name: 'browser_open',
  description: 'Abre uma URL no navegador padrão do usuário',
  parameters: {
    type: 'object',
    properties: {
      url: {
        type: 'string',
        description: 'URL para abrir. Pode ser um endereço completo (https://...) ou um site (youtube.com)',
      },
    },
    required: ['url'],
  },

  async execute({ url }) {
    if (!url) return { error: 'URL não fornecida.' };

    // Garante que tem protocolo
    let finalUrl = url;
    if (!url.startsWith('http://') && !url.startsWith('https://')) {
      finalUrl = `https://${url}`;
    }

    try {
      await execAsync(`start "" "${finalUrl}"`, { shell: true });
      return { success: true, message: `Abri ${finalUrl} no navegador.` };
    } catch (err) {
      return { error: `Não foi possível abrir o navegador: ${err.message}` };
    }
  },
};
