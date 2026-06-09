/**
 * Tool: system_app_open
 * Abre aplicativos no Windows
 */

import { exec } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);

// Mapa de nomes amigáveis para comandos Windows
const APP_MAP = {
  // Acessórios
  'calculadora': 'calc',
  'calculator': 'calc',
  'calc': 'calc',
  'paint': 'mspaint',
  'bloco de notas': 'notepad',
  'notepad': 'notepad',
  'wordpad': 'wordpad',
  'explorador': 'explorer',
  'explorer': 'explorer',

  // Navegadores
  'chrome': 'start chrome',
  'google chrome': 'start chrome',
  'firefox': 'start firefox',
  'edge': 'start msedge',
  'microsoft edge': 'start msedge',

  // Dev
  'vscode': 'code',
  'vs code': 'code',
  'visual studio code': 'code',
  'terminal': 'start cmd',
  'cmd': 'start cmd',
  'powershell': 'start powershell',

  // Sistema
  'gerenciador de tarefas': 'taskmgr',
  'task manager': 'taskmgr',
  'painel de controle': 'control',
  'configurações': 'start ms-settings:',
  'settings': 'start ms-settings:',
  'prompt de comando': 'start cmd',

  // Outros
  'spotify': 'start spotify',
  'discord': 'start discord',
  'teams': 'start teams',
  'word': 'start winword',
  'excel': 'start excel',
  'powerpoint': 'start powerpnt',
  'outlook': 'start outlook',
  'whatsapp': 'start whatsapp',
};

export default {
  name: 'system_app_open',
  description: 'Abre um aplicativo ou programa no Windows. Exemplos: calculadora, paint, chrome, vscode, notepad',
  parameters: {
    type: 'object',
    properties: {
      app: {
        type: 'string',
        description: 'Nome do aplicativo para abrir (ex: calculadora, chrome, vscode, notepad)',
      },
    },
    required: ['app'],
  },

  async execute({ app }) {
    if (!app) return { error: 'Nome do aplicativo não fornecido.' };

    const appLower = app.toLowerCase().trim();
    const command = APP_MAP[appLower];

    if (command) {
      try {
        await execAsync(`start ${command}`, { shell: true });
        return { success: true, message: `${app} aberto com sucesso.` };
      } catch (err) {
        // Tenta diretamente caso falhe
        try {
          await execAsync(command, { shell: true });
          return { success: true, message: `${app} aberto.` };
        } catch (err2) {
          return { error: `Não foi possível abrir "${app}": ${err2.message}` };
        }
      }
    }

    // Tenta abrir diretamente pelo nome
    try {
      await execAsync(`start ${appLower}`, { shell: true });
      return { success: true, message: `Tentei abrir "${app}".` };
    } catch (err) {
      return {
        error: `Não encontrei um comando para "${app}". Aplicativos disponíveis: ${Object.keys(APP_MAP).slice(0, 10).join(', ')}...`,
      };
    }
  },
};
