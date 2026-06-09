/**
 * Tool: python_skill
 * Executa skills implementadas em Python
 * Permite chamar qualquer script em src/tools/python-skills/
 */

import { exec } from 'child_process';
import { promisify } from 'util';
import { readdirSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const execAsync = promisify(exec);
const __dirname = dirname(fileURLToPath(import.meta.url));
const PYTHON_SKILLS_DIR = join(__dirname, '../python-skills');

// Lista skills disponíveis dinamicamente (sem enum hardcoded)
function listAvailableSkills() {
  try {
    return readdirSync(PYTHON_SKILLS_DIR)
      .filter(f => f.endsWith('.py') && !f.startsWith('_'))
      .map(f => f.replace('.py', ''));
  } catch {
    return [];
  }
}

// Encontra o executável Python disponível
async function findPython() {
  for (const cmd of ['python', 'py', 'python3']) {
    try {
      await execAsync(`${cmd} --version`);
      return cmd;
    } catch { /* tenta próximo */ }
  }
  return null;
}

const skillGroups = {
  apps:      'open_youtube, open_google, open_claude, open_kiro, open_vscode, open_spotify, open_whatsapp, open_github',
  system:    'screenshot, clipboard_copy, clipboard_paste, volume_up, volume_down, volume_mute, cpu_usage, ram_usage, disk_usage, list_processes, send_notification',
  security:  'port_scanner, firewall_status, network_connections, suspicious_processes, system_audit, check_dns',
};

export default {
  name: 'python_skill',
  description: `Executa uma skill Python. Grupos disponíveis — Apps: ${skillGroups.apps} | Sistema: ${skillGroups.system} | Segurança: ${skillGroups.security}. Skills extras criadas pelo usuário também estão disponíveis.`,
  parameters: {
    type: 'object',
    properties: {
      skill: {
        type: 'string',
        description: `Nome da skill Python a executar. Skills disponíveis: ${listAvailableSkills().join(', ')}`,
      },
      args: {
        type: 'object',
        description: 'Argumentos opcionais para a skill (ex: { "text": "hello" } para clipboard_copy, { "host": "192.168.1.1" } para port_scanner)',
      },
    },
    required: ['skill'],
  },

  async execute({ skill, args = {} }) {
    if (!skill) return { error: 'Nome da skill não fornecido.' };

    const skillPath = join(PYTHON_SKILLS_DIR, `${skill}.py`);
    if (!existsSync(skillPath)) {
      return { error: `Skill Python "${skill}" não encontrada.` };
    }

    const pythonCmd = await findPython();
    if (!pythonCmd) {
      return { error: 'Python não encontrado. Instale Python 3.10+.' };
    }

    // Passa args como JSON via stdin/argumento
    const argsJson = JSON.stringify(args).replace(/"/g, '\\"');

    try {
      const { stdout, stderr } = await execAsync(
        `${pythonCmd} "${skillPath}" "${argsJson}"`,
        { timeout: 15000, shell: true }
      );

      if (stderr && !stdout) return { error: stderr.trim() };

      try {
        return JSON.parse(stdout.trim());
      } catch {
        return { success: true, output: stdout.trim() };
      }
    } catch (err) {
      return { error: `Erro ao executar skill ${skill}: ${err.message}` };
    }
  },
};
