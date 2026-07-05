/**
 * Skill: hermes_abrir_programa
 * Abre um programa ou executável no Windows usando o Hermes.
 */

import { exec } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);

export default {
  name: 'hermes_abrir_programa',
  description: 'Inicia um programa ou IDE (ex: code, notepad, C:\\Program Files\\...) usando o Hermes.',
  parameters: {
    type: 'object',
    properties: {
      caminho_ou_nome: {
        type: 'string',
        description: 'Nome ou caminho absoluto do executável a abrir.'
      }
    },
    required: ['caminho_ou_nome']
  },

  async execute({ caminho_ou_nome }) {
    try {
      await execAsync(`start "" "${caminho_ou_nome}"`);
      return { success: true, message: `Programa "${caminho_ou_nome}" aberto com sucesso via Hermes.` };
    } catch (error) {
      return { success: false, error: error.message };
    }
  }
};
