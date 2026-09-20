/**
 * Tool: coderabbit_review
 * Envia codigo para revisao automatica pelo CodeRabbit
 * 
 * CodeRabbit e uma plataforma de revisao de codigo automatizada com IA
 * Site: https://coderabbit.ai
 * GitHub: https://github.com/coderabbitai
 * 
 * Requisitos:
 * - Configure CODE_RABBIT_API_KEY no .env
 * - O repositorio deve estar no GitHub com o CodeRabbit instalado
 */

import { exec } from 'child_process';
import { promisify } from 'util';
import fetch from 'node-fetch';

const execAsync = promisify(exec);

/**
 * Obtem o diretorio do repositorio Git atual
 */
async function getGitRepoPath() {
  try {
    const { stdout } = await execAsync('git rev-parse --show-toplevel', { 
      cwd: process.cwd(),
      encoding: 'utf8'
    });
    return stdout.trim();
  } catch (err) {
    return process.cwd();
  }
}

/**
 * Obtem o nome do branch atual
 */
async function getGitBranch() {
  try {
    const { stdout } = await execAsync('git rev-parse --abbrev-ref HEAD', {
      cwd: process.cwd(),
      encoding: 'utf8'
    });
    return stdout.trim().replace('refs/heads/', '');
  } catch (err) {
    return 'main';
  }
}

/**
 * Obtem a URL remota do repositorio
 */
async function getGitRemoteUrl() {
  try {
    const { stdout } = await execAsync('git config --get remote.origin.url', {
      cwd: process.cwd(),
      encoding: 'utf8'
    });
    return stdout.trim();
  } catch (err) {
    return null;
  }
}

export default {
  name: 'coderabbit_review',
  description: 'Solicita uma revisao de codigo automatica pelo CodeRabbit. Pode revisar arquivos especificos, commits ou pull requests.',
  parameters: {
    type: 'object',
    properties: {
      file_path: {
        type: 'string',
        description: 'Caminho do arquivo a ser revisado (opcional, se nao for fornecido, revisa o diretorio atual)',
      },
      commit_hash: {
        type: 'string',
        description: 'Hash do commit a ser revisado',
      },
      pr_number: {
        type: 'number',
        description: 'Numero do Pull Request a ser revisado',
      },
      message: {
        type: 'string',
        description: 'Mensagem adicional para o revisor de IA',
      },
      focus: {
        type: 'string',
        description: 'Area de foco para a revisao (ex: "seguranca", "desempenho", "estilo")',
        enum: ['seguranca', 'desempenho', 'estilo', 'boas-praticas', 'documentacao', 'testes', 'todos'],
      },
    },
    required: [],
  },

  async execute({ file_path, commit_hash, pr_number, message, focus }) {
    const apiKey = process.env.CODE_RABBIT_API_KEY;
    
    if (!apiKey) {
      return {
        error: 'CODE_RABBIT_API_KEY nao configurado no .env. Configure sua chave API do CodeRabbit.',
        instructions: '1. Obtenha sua chave em https://coderabbit.ai/settings/api\n2. Adicione ao .env: CODE_RABBIT_API_KEY=sua_chave_aqui'
      };
    }

    try {
      const repoPath = await getGitRepoPath();
      const branch = await getGitBranch();
      const remoteUrl = await getGitRemoteUrl();

      // Extrair owner/repo da URL remota
      let repoFullName = null;
      if (remoteUrl) {
        const match = remoteUrl.match(/(?:github\.com[:/]|git@github\.com:)(.+)\.git/);
        if (match) {
          repoFullName = match[1];
        }
      }

      if (!repoFullName) {
        return {
          error: 'Nao foi possivel identificar o repositorio GitHub. Verifique se esta em um repositorio Git valido.',
        };
      }

      // Montar a URL da API do CodeRabbit
      const apiUrl = `https://api.coderabbit.ai/v1/reviews`;

      // Montar o payload
      const payload = {
        repo_full_name: repoFullName,
        branch,
      };

      if (file_path) {
        payload.file_path = file_path;
      }

      if (commit_hash) {
        payload.commit_sha = commit_hash;
      }

      if (pr_number) {
        payload.pr_number = pr_number;
      }

      if (message) {
        payload.message = message;
      }

      // Mapear focus para o formato esperado
      const focusMap = {
        'seguranca': 'security',
        'desempenho': 'performance',
        'estilo': 'style',
        'boas-praticas': 'best_practices',
        'documentacao': 'documentation',
        'testes': 'testing',
        'todos': 'comprehensive',
      };

      if (focus && focusMap[focus]) {
        payload.focus = focusMap[focus];
      }

      const response = await fetch(apiUrl, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'User-Agent': 'SamuelAI/1.0',
        },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        return {
          error: `Erro na API do CodeRabbit: ${response.status} - ${errorData.message || response.statusText}`,
        };
      }

      const data = await response.json();

      return {
        success: true,
        message: 'Revisao de codigo solicitada com sucesso!',
        review_id: data.id,
        url: data.url || `https://coderabbit.ai/${repoFullName}/reviews/${data.id}`,
        status: data.status,
        files_reviewed: data.files_reviewed || [],
      };

    } catch (err) {
      return {
        error: `Nao foi possivel solicitar revisao do CodeRabbit: ${err.message}`,
        stack: process.env.NODE_ENV === 'development' ? err.stack : undefined,
      };
    }
  },
};
