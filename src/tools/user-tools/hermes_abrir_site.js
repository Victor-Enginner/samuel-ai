/**
 * Skill: hermes_abrir_site
 * Abre uma URL no navegador usando o Hermes.
 */

import { exec } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);

export default {
  name: 'hermes_abrir_site',
  description: 'Abre um site ou URL específica no navegador usando o Hermes.',
  parameters: {
    type: 'object',
    properties: {
      url: {
        type: 'string',
        description: 'URL do site a abrir (ex: google.com, github.com).'
      }
    },
    required: ['url']
  },

  async execute({ url }) {
    try {
      let cleanUrl = url;
      if (!cleanUrl.startsWith('http://') && !cleanUrl.startsWith('https://')) {
        cleanUrl = 'https://' + cleanUrl;
      }
      await execAsync(`start "" "${cleanUrl}"`);
      return { success: true, message: `Site ${cleanUrl} aberto com sucesso via Hermes.` };
    } catch (error) {
      return { success: false, error: error.message };
    }
  }
};
