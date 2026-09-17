/**
 * Tool: coderabbit_review
 * Envia código para revisão automática pelo CodeRabbit
 * 
 * CodeRabbit é uma plataforma de revisão de código automatizada com IA
 * Site: https://coderabbit.ai
 * GitHub: https://github.com/coderabbitai
 * 
 * Requisitos:
 * - Configure CODE_RABBIT_API_KEY no .env
 * - O repositório deve estar no GitHub com o CodeRabbit instalado
 */

import { exec } from 'child_process';
import { promisify } from 'util';
import fetch from 'node-fetch';

const execAsync = promisify(exec);

/**
 * Obtém o diretório do repositório Git atual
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
 * Obtém o nome do branch atual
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
 * Obtém a URL remota do repositório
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
  description: 'Solicita uma revisão de código automática pelo CodeRabbit. Pode revisar arquivos específicos, commits ou pull requests.',
  parameters: {
    type: 'object',
    properties: {
      file_path: {
        type: 'string',
        description: 'Caminho do arquivo a ser revisado (opcional, se não for fornecido, revisa o diretório atual)',
      },
      commit_hash: {
        type: 'string',
        description: 'Hash do commit a ser revisado',
      },
      pr_number: {
        type: 'number',
        description: 'Número do Pull Request a ser revisado',
      },
      message: {
        type: 'string',
        description: 'Mensagem adicional para o revisor de IA',
      },
      focus: {
        type: 'string',
        description: 'Área de foco para a revisão (ex: "segurança", "desempenho", "estilo")',
        enum: ['seguranca', 'desempenho', 'estilo', 'boas-praticas', 'documentacao', 'testes', 'todos'],
      },
    },
    required: [],
  },

  async execute({ file_path, commit_hash, pr_number, message, focus }) {
    const apiKey = process.env.CODE_RABBIT_API_KEY;
    
    if (!apiKey) {
      return {
        error: 'CODE_RABBIT_API_KEY não configurado no .env. Configure sua chave API do CodeRabbit.',
        instructions: '1. Obtenha sua chave em https://coderabbit.ai/settings/api
2. Adicione ao .env: CODE_RABBIT_API_KEY=sua_chave_aqui'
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
          error: 'Não foi possível identificar o repositório GitHub. Verifique se está em um repositório Git válido.',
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
        message: `Revisão de código solicitada com sucesso!`,
        review_id: data.id,
        url: data.url || `https://coderabbit.ai/${repoFullName}/reviews/${data.id}`,
        status: data.status,
        files_reviewed: data.files_reviewed || [],
      };

    } catch (err) {
      return {
        error: `Não foi possível solicitar revisão do CodeRabbit: ${err.message}`,
        stack: process.env.NODE_ENV === 'development' ? err.stack : undefined,
      };
    }
  },
};
