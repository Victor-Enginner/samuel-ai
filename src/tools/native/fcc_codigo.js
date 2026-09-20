/**
 * Tool: fcc_codigo
 *
 * Integração com Free Claude Code (https://github.com/Alishahryar1/free-claude-code).
 * Dispara um agente de código (fcc-claude / fcc-codex / fcc-opencode / fcc-aider)
 * já conectado aos provedores free do FCC, em modo headless, dentro de uma pasta.
 *
 * O FCC fornece 1.3B+ tokens/mês gratuitos de 53+ provedores ToS-friendly — o
 * Samuel usa isso como "bateria de código" sem gastar as cotas dos outros providers.
 *
 * ENV:
 *   FCC_AGENT_BIN=fcc-claude   (launcher no PATH; veja outros: fcc-codex, fcc-opencode…)
 *   FCC_TIMEOUT_MS=600000
 */

import { exec, execFileSync } from 'child_process';
import { promisify } from 'util';
import { existsSync } from 'fs';
import { resolve } from 'path';

const execAsync = promisify(exec);

/** Verifica se um binário existe no PATH (sem lançar exceção). */
function commandExistsSync(bin) {
  if (!bin) return false;
  const cmd = process.platform === 'win32' ? 'where' : 'command';
  const arg = process.platform === 'win32' ? bin : ['-v', bin];
  try {
    execFileSync(cmd, Array.isArray(arg) ? arg : [arg], { stdio: 'pipe', windowsHide: true });
    return true;
  } catch {
    return false;
  }
}

const TIMEOUT_MS = Math.max(30_000, Number(process.env.FCC_TIMEOUT_MS) || 600_000);
const AGENT_BIN = String(process.env.FCC_AGENT_BIN || 'fcc-claude').trim();

// Cada CLI de código tem seu próprio modo headless:
//   claude/FCC → `agente -p "tarefa"`   | codex → `codex exec "tarefa"`
//   opencode   → `opencode run "tarefa"` | aider → `aider --message "tarefa"`
// O parâmetro HEADLESS_FLAG devolve o formato certo por launcher.
const HEADLESS_FLAG = new Map([
  ['fcc-claude', ['-p']],
  ['fcc-codex', ['exec']],
  ['fcc-pi', ['-p']],
  ['fcc-opencode', ['run']],
  ['fcc-cline', ['-p']],
  ['fcc-hermes', ['-p']],
  ['fcc-dsh', ['-p']],
  ['fcc-grok', ['-p']],
  ['fcc-muse', ['-p']],
  ['fcc-aider', ['--message']],
  // CLIs nativos (sem FCC) — mesmo contrato, outro binário:
  ['claude', ['-p']],
  ['codex', ['exec']],
  ['opencode', ['run']],
  ['aider', ['--message']],
]);

const AGENTS = new Set(HEADLESS_FLAG.keys());

/** Monta o comando headless do agente: binário + flag + prompt citado. */
function buildAgentCommand(agent, prompt) {
  const flags = HEADLESS_FLAG.get(agent) || ['-p'];
  const quoted = `"${prompt.replace(/"/g, '\\"')}"`;
  return [`"${agent}"`, ...flags, quoted].join(' ');
}

export default {
  name: 'fcc_codigo',
  description: 'Executa um agente de CODAR do Free Claude Code (claude/codex/opencode/aider etc.) em modo headless dentro de uma pasta de projeto, usando os modelos gratuitos do FCC. Use quando o usuário pedir para programar, refatorar ou explicar código de um projeto e quiser usar a bateria free do FCC. Requer o FCC instalado (scripts/install.ps1 do repo) e o launcher no PATH.',
  maxRetries: 1,
  timeoutMs: () => TIMEOUT_MS,
  parameters: {
    type: 'object',
    properties: {
      tarefa: { type: 'string', description: 'O que o agente deve fazer (prompt completo, autocontido).' },
      pasta: { type: 'string', description: 'Caminho da pasta do projeto. Padrão: pasta atual do Samuel.' },
      agente: {
        type: 'string',
        enum: ['fcc-claude', 'fcc-codex', 'fcc-pi', 'fcc-opencode', 'fcc-cline', 'fcc-hermes', 'fcc-dsh', 'fcc-grok', 'fcc-muse', 'fcc-aider', 'claude', 'codex', 'opencode', 'aider'],
        description: 'Agente de código: launchers do FCC (fcc-*) ou CLIs nativos instalados (claude, codex, opencode, aider). Padrão: FCC_AGENT_BIN ou o primeiro disponível no PATH.',
      },
      modo: {
        type: 'string',
        enum: ['editar', 'planejar'],
        description: 'editar = aplica mudanças (padrão). planejar = só proposta, sem tocar em nada.',
      },
    },
    required: ['tarefa'],
  },

  async execute(args, context = {}) {
    const tarefa = String(args?.tarefa || '').trim();
    if (!tarefa) {
      return { success: false, error: true, message: 'Descreva a tarefa de código.' };
    }

    let pasta = String(args?.pasta || process.cwd()).trim();
    try {
      pasta = resolve(pasta);
      if (!existsSync(pasta)) {
        return { success: false, error: true, message: `A pasta não existe: ${pasta}` };
      }
    } catch {
      return { success: false, error: true, message: 'Caminho de pasta inválido.' };
    }

    // Resolve o agente: explícito → FCC_AGENT_BIN → primeiro disponível no PATH.
    const pickAvailable = () => {
      const preferidos = [AGENT_BIN, 'fcc-claude', 'codex', 'opencode', 'claude', 'aider'];
      for (const nome of preferidos) {
        if (nome && commandExistsSync(nome)) return nome;
      }
      return null;
    };
    let agent = String(args?.agente || '').trim();
    if (agent) {
      if (!AGENTS.has(agent)) {
        return { success: false, error: true, message: `Agente desconhecido: "${agent}". Opções: ${[...AGENTS].join(', ')}.` };
      }
    } else {
      agent = pickAvailable();
      if (!agent) {
        return {
          success: false,
          error: true,
          message: 'Nenhum agente de código disponível no PATH. Instale o FCC (install.ps1 do repo) ou um CLI: codex, opencode, claude, aider.',
        };
      }
    }
    const modo = args?.modo === 'planejar' ? 'planejar' : 'editar';

    // Planejamento via prompt explícito — cada harness respeita a instrução
    // textual porque os modos nativos variam demais entre CLIs.
    const planejarSuffix = modo === 'planejar'
      ? '\n\nNÃO altere nenhum arquivo. Apresente apenas o plano detalhado.'
      : '';
    const promptCmd = `${tarefa}${planejarSuffix}`;
    const cmd = buildAgentCommand(agent, promptCmd);

    try {
      // Executa via shell para respeitar .cmd/.ps1 shims do Windows no PATH
      const { stdout, stderr } = await execAsync(cmd, {
        cwd: pasta,
        timeout: TIMEOUT_MS,
        maxBuffer: 10 * 1024 * 1024,
        windowsHide: true,
        env: { ...process.env, FCC_HEADLESS: '1' },
      });

      const output = String(stdout || stderr || '').trim();
      if (!output) {
        return { success: false, error: true, message: 'O agente não devolveu saída. Verifique se o FCC está configurado (Admin UI) e autenticado.' };
      }

      return {
        success: true,
        agente: agent,
        modo,
        pasta,
        output: output.slice(0, 8000),
        message: modo === 'planejar'
          ? `Plano do agente ${agent} pronto.`
          : `Agente ${agent} concluiu a tarefa.`,
      };
    } catch (error) {
      const timedOut = /timed out|TIMEOUT/i.test(String(error?.message));
      return {
        success: false,
        error: true,
        timedOut,
        message: timedOut
          ? `O agente ${agent} excedeu ${Math.round(TIMEOUT_MS / 60000)} min. Tente uma tarefa menor.`
          : `Falha ao executar ${agent}: ${String(error?.message || error).slice(0, 300)}`,
        dica: 'O FCC precisa estar instalado e com provedor configurado. Instale com o install.ps1 do repositório e configure uma chave no Admin UI.',
      };
    }
  },
};
