/**
 * Tool: python_skill
 * Executa skills implementadas em Python
 * Permite chamar qualquer script em src/tools/python-skills/
 */

import { exec, spawn } from 'child_process';
import { promisify } from 'util';
import { readdirSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const execAsync = promisify(exec);

// ─── Salto 1 (Auditoria 2026-09-16): execução SEM shell ────────────────────────
// Antes: exec(`python "skill.py" "argsJson"`, { shell: true }) — o escape só de
// `"` permitia command injection via args (ex.: query com `" & del /q ... & "`).
// Agora: spawn com ARRAY de argv e shell desativado — os argumentos são dados,
// nunca interpretados. Um `& whoami` dentro do JSON vira texto, não comando.
export const PYTHON_SKILL_NO_SHELL = true;

/** Monta o comando de execução como argv puro (auditável pelo Chimera/tests). */
export function buildSkillCommand(pythonCmd, skillPath, args) {
  return { file: pythonCmd, args: [skillPath, JSON.stringify(args ?? {})], shell: false };
}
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

// Encontra o executável Python disponível (cacheado — evita rodar `--version` a cada skill)
let _pythonCmd = null;
async function findPython() {
  if (_pythonCmd) return _pythonCmd;
  for (const cmd of ['python', 'py', 'python3']) {
    try {
      await execAsync(`${cmd} --version`);
      _pythonCmd = cmd;
      return cmd;
    } catch { /* tenta próximo */ }
  }
  return null;
}

const skillGroups = {
  apps:      'open_youtube, open_google (args:{query} para pesquisar), open_claude, open_kiro, open_vscode, open_spotify, open_whatsapp, open_github',
  system:    'screenshot, screen_read (lê texto da tela), clipboard_copy, clipboard_paste, cpu_usage, ram_usage, disk_usage, list_processes, send_notification (args:{title,message})',
  security:  'port_scanner (args:{host}), firewall_status, network_connections, suspicious_processes, system_audit, check_dns',
  controle:  'computer_control (args:{acao:"clicar"|"digitar"|"atalho"|"rolar"|"pressionar", x, y, texto, teclas, direcao, tecla}), volume_controle (args:{acao:"aumentar"|"diminuir"|"mute"|"unmute"})',
  janelas:   'janela_organizar, janela_fechar_todas (args:{programa}), abrir_janelas_separadas (args:{urls:[...]} — cada site em janela própria)',
  arquivos:  'pasta_abrir (args:{pasta}), arquivo_procurar (args:{nome,pasta}), nota_criar (args:{texto})',
};

export default {
  name: 'python_skill',
  description: `Executa uma skill Python local no computador do usuário. Use para abrir apps, ler/capturar a tela, controlar mouse e teclado, volume/som/áudio (aumentar, diminuir, mutar, silenciar, tirar o mudo), janelas e checar o sistema. Grupos — Apps: ${skillGroups.apps} | Sistema: ${skillGroups.system} | Controle: ${skillGroups.controle} | Janelas: ${skillGroups.janelas} | Arquivos/Notas: ${skillGroups.arquivos} | Segurança: ${skillGroups.security}.`,
  parameters: {
    type: 'object',
    properties: {
      skill: {
        type: 'string',
        description: `Nome da skill Python a executar. Skills disponíveis: ${listAvailableSkills().join(', ')}`,
      },
      args: {
        type: 'object',
        description: 'Argumentos da skill, conforme indicado no grupo (ex: {"query":"gatos"} para open_google, {"acao":"mute"} para volume_controle, {"urls":["youtube.com","github.com"]} para abrir_janelas_separadas)',
      },
    },
    required: ['skill'],
  },

  // Skills de varredura levam MUITO mais que o padrão (system_audit ~25s no
  // i7-3770S) — matar no meio gera "Command failed" fantasma e dispara o healer
  // numa skill saudável. Timeout por skill, com folga.
  timeoutForSkill(skill) {
    const SLOW_SKILLS = {
      system_audit:         90000,
      port_scanner:         60000,
      suspicious_processes: 60000,
      arquivo_procurar:     60000,
      check_dns:            30000,
      network_connections:  30000,
    };
    return SLOW_SKILLS[skill] || 20000;
  },

  // O executor usa isto para não impor o teto global de 30s em skills lentas
  timeoutMs({ skill } = {}) {
    return this.timeoutForSkill(skill) + 5000; // margem sobre o timeout do child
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

    // Execução sem shell: argv array — argumentos jamais são interpretados.
    const { file, args: argv } = buildSkillCommand(pythonCmd, skillPath, args);
    const timeout = this.timeoutForSkill(skill);

    return await new Promise((resolvePromise) => {
      let stdout = '';
      let stderr = '';
      let done = false;

      const finish = (res) => {
        if (done) return;
        done = true;
        clearTimeout(killer);
        resolvePromise(res);
      };

      let child;
      try {
        child = spawn(file, argv, { shell: false, windowsHide: true });
      } catch (err) {
        return resolvePromise({ error: `Erro ao executar skill ${skill}: ${err.message}` });
      }

      const killer = setTimeout(() => {
        try { child.kill(); } catch { /* ignore */ }
        // Timeout é erro de TEMPO, não de código: o executor NÃO re-tenta nem aciona o healer.
        finish({ error: `Skill ${skill} excedeu o tempo limite de ${Math.round(timeout / 1000)}s.`, timedOut: true });
      }, timeout);

      child.stdout?.on('data', (d) => { stdout += d.toString(); });
      child.stderr?.on('data', (d) => { stderr += d.toString(); });

      child.on('error', (err) => {
        finish({ error: `Não consegui executar o Python ("${pythonCmd}"). Instale Python 3.10+. (${err.message})` });
      });

      child.on('close', () => {
        if (stderr && !stdout) return finish({ error: stderr.trim() });
        try {
          finish(JSON.parse(stdout.trim()));
        } catch {
          finish({ success: true, output: stdout.trim() });
        }
      });
    });
  },
};
