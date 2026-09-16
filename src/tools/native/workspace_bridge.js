/**
 * Tool: workspace_bridge
 * Estágio 12 — IDE & Workspace Bridge
 * Ponte de automação com IDEs (VS Code, Kiro AI) e operações avançadas de workspace/Git.
 * Inspirado em MiniMax-AI/cli, bradagi/awesome-cli-coding-agents e Aider.
 */

import { exec } from 'child_process';
import { promisify } from 'util';
import path from 'path';
import fs from 'fs';

const execAsync = promisify(exec);

export async function runWorkspaceBridge({ action = 'workspace_info', filePath, line, commitMessage, targetDir = process.cwd() } = {}) {
  const root = path.resolve(targetDir);

  try {
    switch (action) {
      case 'git_status': {
        const { stdout: branch } = await execAsync('git branch --show-current', { cwd: root }).catch(() => ({ stdout: 'não-git' }));
        const { stdout: status } = await execAsync('git status --short', { cwd: root }).catch(() => ({ stdout: 'Sem repositório git ativo' }));
        
        const lines = status.trim().split('\n').filter(Boolean);
        const isClean = lines.length === 0;

        return {
          success: true,
          action,
          branch: branch.trim(),
          isClean,
          modifiedFilesCount: lines.length,
          statusOutput: status.trim() || 'Diretório limpo (nenhuma alteração pendente).',
          message: `Branch: "${branch.trim()}". ${isClean ? 'Diretório de trabalho limpo.' : `${lines.length} arquivo(s) modificado(s)/pendente(s).`}`
        };
      }

      case 'git_diff': {
        const { stdout: diffStat } = await execAsync('git diff --stat', { cwd: root }).catch(() => ({ stdout: '' }));
        const { stdout: diffBody } = await execAsync('git diff -U2', { cwd: root }).catch(() => ({ stdout: '' }));

        const output = diffBody.trim() || diffStat.trim() || 'Nenhuma diferença não comitada encontrada.';
        return {
          success: true,
          action,
          diffSummary: diffStat.trim(),
          diffText: output.slice(0, 3000),
          message: diffStat.trim() ? `Resumo do Git Diff:\n${diffStat.trim()}` : 'Nenhum diff pendente.'
        };
      }

      case 'git_commit': {
        const { stdout: status } = await execAsync('git status --short', { cwd: root }).catch(() => ({ stdout: '' }));
        if (!status.trim()) {
          return { success: false, action, message: 'Nenhuma alteração para comitar no repositório.' };
        }

        let msg = commitMessage;
        if (!msg) {
          const files = status.trim().split('\n').slice(0, 3).map(l => l.trim().split(/\s+/).pop()).join(', ');
          msg = `feat(samuel-auto): alterações automáticas em ${files}`;
        }

        await execAsync('git add -A', { cwd: root });
        const { stdout: commitRes } = await execAsync(`git commit -m "${msg.replace(/"/g, '\\"')}"`, { cwd: root });

        return {
          success: true,
          action,
          commitMessage: msg,
          commitOutput: commitRes.trim(),
          message: `Commit realizado com sucesso: "${msg}"`
        };
      }

      case 'ide_open': {
        let cmd = 'code .';
        if (filePath) {
          const targetFile = path.resolve(root, filePath);
          cmd = line ? `code -g "${targetFile}:${line}"` : `code "${targetFile}"`;
        }

        exec(cmd, { cwd: root });
        return {
          success: true,
          action,
          cmdExecuted: cmd,
          message: filePath ? `Abrindo arquivo "${filePath}" no VS Code.` : `Abrindo projeto no VS Code.`
        };
      }

      case 'workspace_info':
      default: {
        const hasGit = fs.existsSync(path.join(root, '.git'));
        const hasPackageJson = fs.existsSync(path.join(root, 'package.json'));
        let projectType = 'Geral';
        let mainDep = [];

        if (hasPackageJson) {
          try {
            const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
            projectType = `Node.js (${pkg.name || 'projeto'})`;
            mainDep = Object.keys(pkg.dependencies || {}).slice(0, 5);
          } catch { /* ok */ }
        }

        const { stdout: branch } = hasGit ? await execAsync('git branch --show-current', { cwd: root }).catch(() => ({ stdout: '' })) : { stdout: '' };

        return {
          success: true,
          action: 'workspace_info',
          root,
          projectType,
          hasGit,
          branch: branch.trim() || 'N/A',
          mainDependencies: mainDep,
          message: `Workspace "${path.basename(root)}" [${projectType}]. Git: ${hasGit ? `Ativo (branch ${branch.trim()})` : 'Inativo'}.`
        };
      }
    }
  } catch (error) {
    return { success: false, action, error: error.message };
  }
}

export default {
  name: 'workspace_bridge',
  description: 'Estágio 12 IDE & Workspace Bridge: Controla a ponte de integração com IDEs (VS Code/Kiro) e operações automatizadas de repositório Git (status, diff, commit inteligente, abertura de arquivos em linha específica).',
  parameters: {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        description: 'Ação do workspace/Git: "git_status" (status do repositório), "git_diff" (ver diferenças não comitadas), "git_commit" (realizar commit automático), "ide_open" (abrir projeto/arquivo no VS Code), "workspace_info" (resumo do projeto).',
        enum: ['git_status', 'git_diff', 'git_commit', 'ide_open', 'workspace_info']
      },
      filePath: {
        type: 'string',
        description: 'Caminho do arquivo para abrir na IDE (utilizado com ide_open).'
      },
      line: {
        type: 'number',
        description: 'Número da linha para posicionar o cursor na IDE (opcional para ide_open).'
      },
      commitMessage: {
        type: 'string',
        description: 'Mensagem do commit (opcional para git_commit, se omitida será gerada automaticamente).'
      }
    },
    required: ['action']
  },

  async execute({ action, filePath, line, commitMessage }) {
    return await runWorkspaceBridge({ action, filePath, line, commitMessage });
  }
};
