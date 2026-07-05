/**
 * Skill: abre_gravador_de_tela
 * Abre o gravador de tela no Windows
 * Criada automaticamente pelo Samuel AI
 */

import { exec } from 'child_process';
import { promisify } from 'util';
const execAsync = promisify(exec);

export default {
  name: 'abre_gravador_de_tela',
  description: 'Abre o gravador de passos (Problem Steps Recorder - psr.exe) do Windows.',
  parameters: {
    type: 'object',
    properties: {}
  },

  async execute(args) {
    try {
      await execAsync('start psr.exe');
      return { success: true, message: 'Gravador de passos do Windows (psr.exe) aberto com sucesso' };
    } catch (error) {
      return { success: false, error: error.message };
    }
  },
};
