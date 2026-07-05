/**
 * Skill: open_screen_recorder
 * Abre o gravador de tela que o usuário baixou no computador
 * Criada automaticamente pelo Samuel AI
 */

import { exec } from 'child_process';
import path from 'path';
import fs from 'fs';
import { promisify } from 'util';
const execAsync = promisify(exec);

export default {
  name: 'open_screen_recorder',
  description: 'Abre o gravador de tela/passos nativo ou alternativo no Windows.',
  parameters: {
    type: 'object',
    properties: {},
    required: []
  },

  async execute(args) {
    try {
      // Tenta abrir o Snipping Tool (que possui modo gravador de tela no Windows 11) ou psr.exe
      await execAsync('start snippingtool://clip');
      return { success: true, message: 'Gravador de tela/ferramenta de captura aberta com sucesso' };
    } catch (erro) {
      try {
        await execAsync('start psr.exe');
        return { success: true, message: 'Gravador de passos aberto com sucesso' };
      } catch (err2) {
        return { success: false, message: `Erro ao abrir gravador: ${erro.message} / ${err2.message}` };
      }
    }
  },
};
