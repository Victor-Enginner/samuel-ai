/**
 * Skill: hermes_pesquisar_google
 * Realiza uma pesquisa no Google usando o Hermes.
 */

import { exec } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);

export default {
  name: 'hermes_pesquisar_google',
  description: 'Realiza uma pesquisa no Google por um termo específico usando o Hermes.',
  parameters: {
    type: 'object',
    properties: {
      termo: {
        type: 'string',
        description: 'O termo de pesquisa a buscar no Google.'
      }
    },
    required: ['termo']
  },

  async execute({ termo }) {
    try {
      const encoded = encodeURIComponent(termo);
      await execAsync(`start "" "https://www.google.com/search?q=${encoded}"`);
      return { success: true, message: `Pesquisa por "${termo}" iniciada no Google via Hermes.` };
    } catch (error) {
      return { success: false, error: error.message };
    }
  }
};
