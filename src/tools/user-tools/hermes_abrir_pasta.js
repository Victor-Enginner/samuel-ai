/**
 * Skill: hermes_abrir_pasta
 * Abre uma pasta no Explorer usando o Hermes.
 */

import { exec } from 'child_process';
import { promisify } from 'util';
import path from 'path';

const execAsync = promisify(exec);

export default {
  name: 'hermes_abrir_pasta',
  description: 'Abre um diretório ou pasta do Windows no File Explorer usando o Hermes.',
  parameters: {
    type: 'object',
    properties: {
      caminho: {
        type: 'string',
        description: 'Caminho absoluto da pasta no Windows.'
      }
    },
    required: ['caminho']
  },

  async execute({ caminho }) {
    try {
      const normalized = path.normalize(caminho);
      await execAsync(`explorer "${normalized}"`);
      return { success: true, message: `Pasta "${normalized}" aberta no File Explorer via Hermes.` };
    } catch (error) {
      return { success: false, error: error.message };
    }
  }
};
