/**
 * Skill: open_router_lora
 * Abre o Open Router Free de Lora e executa texto no chat
 * Criada automaticamente pelo Samuel AI
 */

import { exec, spawn } from 'child_process';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { promisify } from 'util';

const execAsync = promisify(exec);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export default {
  name: 'open_router_lora',
  description: 'Abre o Open Router Free de Lora e executa texto no chat.',
  parameters: {
    type: 'object',
    properties: {
      texto: {
        type: 'string',
        description: 'Texto a ser executado no chat'
      }
    },
    required: ['texto']
  },

  async execute({ texto }) {
    try {
      const platform = process.platform;
      let openRouterCmd = '';
      const baseDir = path.join(__dirname, '..');

      if (platform === 'win32') {
        openRouterCmd = `start "" "${path.join(baseDir, 'open-router-free-lora', 'open-router-free-lora.exe')}"`;
      } else if (platform === 'darwin') {
        openRouterCmd = `open "${path.join(baseDir, 'open-router-free-lora', 'open-router-free-lora.app')}"`;
      } else {
        openRouterCmd = `xdg-open "${path.join(baseDir, 'open-router-free-lora', 'open-router-free-lora.exe')}"`;
      }

      await execAsync(openRouterCmd);

      // Espera alguns segundos para carregar
      await new Promise(resolve => setTimeout(resolve, 2000));

      const chatCmd = `node "${path.join(baseDir, 'chat.js')}" "${texto.replace(/"/g, '\\"')}"`;
      const child = spawn(chatCmd, { shell: true });

      child.stdout.on('data', (data) => {
        console.log(`Chat: ${data.toString()}`);
      });
      child.stderr.on('data', (data) => {
        console.error(`Erro: ${data.toString()}`);
      });

      return { success: true, message: 'Texto enviado para execução com sucesso' };
    } catch (error) {
      return { success: false, error: error.message };
    }
  },
};
