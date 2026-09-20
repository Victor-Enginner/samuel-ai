/**
 * Native Tool: agentes_externos
 * 
 * Gerencia agentes externos no Samuel AI.
 * Permite:
 *   - Listar agentes disponíveis
 *   - Carregar/descarregar agentes
 *   - Importar agentes de repositórios
 *   - Executar agentes externos
 *   - Gerenciar sandboxes
 */

import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { registry } from '../../agents/registry.js';
import externalLoader from '../../agents/external/externalLoader.js';
import sandboxManager from '../../agents/external/sandbox/sandboxManager.js';
import { orchestrator } from '../../agents/index.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = join(__dirname, '../../../..');

export default {
  name: 'agentes_externos',
  description: 'Gerencia agentes externos: listar, importar, executar, remover',
  parameters: {
    type: 'object',
    properties: {
      acao: {
        type: 'string',
        enum: [
          'listar',           // Listar todos os agentes
          'listar_externos',  // Listar apenas agentes externos
          'listar_internos',  // Listar apenas agentes internos
          'detalhes',         // Detalhes de um agente específico
          'carregar',         // Carregar um agente na memória
          'descarregar',      // Descarregar um agente
          'ativar',           // Ativar um agente
          'desativar',        // Desativar um agente
          'executar',         // Executar um agente com uma tarefa
          'importar_github',   // Importar agente de repositório GitHub
          'importar_npm',      // Importar agente de pacote npm
          'importar_url',      // Importar agente de URL
          'importar_local',    // Importar agente de caminho local
          'remover',          // Remover um agente externo
          'atualizar',        // Atualizar um agente externo
          'status',           // Status de um agente
          'sandbox_listar',   // Listar sandboxes
          'sandbox_criar',    // Criar um sandbox
          'sandbox_remover',  // Remover um sandbox
          'sandbox_executar', // Executar código em sandbox
          'frameworks',       // Listar frameworks disponíveis
          'executar_framework', // Executar tarefa com framework específico
          'debate',           // Criar debate multi-agentes
          'workflow',         // Executar workflow multi-agentes
        ],
        description: 'Ação a executar',
      },
      // Parâmetros para listar
      tipo: {
        type: 'string',
        enum: ['internal', 'external', 'adapter', 'plugin', 'custom'],
        description: 'Tipo de agente (para filtragem)',
      },
      status: {
        type: 'string',
        enum: ['registered', 'loaded', 'active', 'disabled', 'error'],
        description: 'Status do agente (para filtragem)',
      },
      
      // Parâmetros para detalhes/carregar/descarregar/ativar/desativar/executar/remover/atualizar/status
      agent_id: {
        type: 'string',
        description: 'ID do agente',
      },
      
      // Parâmetros para executar
      tarefa: {
        type: 'string',
        description: 'Tarefa para o agente executar',
      },
      
      // Parâmetros para importar
      repositorio: {
        type: 'string',
        description: 'Repositório GitHub (formato: owner/repo)',
      },
      pacote: {
        type: 'string',
        description: 'Pacote npm (formato: @scope/name ou name)',
      },
      url: {
        type: 'string',
        description: 'URL do arquivo ou módulo',
      },
      caminho: {
        type: 'string',
        description: 'Caminho local (relativo ao diretório do Samuel)',
      },
      branch: {
        type: 'string',
        description: 'Branch do repositório (padrão: main)',
      },
      sub_caminho: {
        type: 'string',
        description: 'Subpath dentro do repositório',
      },
      nome: {
        type: 'string',
        description: 'Nome customizado para o agente',
      },
      
      // Parâmetros para sandbox
      sandbox_id: {
        type: 'string',
        description: 'ID do sandbox',
      },
      codigo: {
        type: 'string',
        description: 'Código JavaScript a executar no sandbox',
      },
      modulo: {
        type: 'string',
        description: 'Caminho do módulo a executar no sandbox',
      },
      
      // Parâmetros para executar com framework
      framework: {
        type: 'string',
        enum: ['autogen', 'crewai', 'langgraph'],
        description: 'Framework a usar',
      },
      
      // Parâmetros para debate
      topico: {
        type: 'string',
        description: 'Tópico do debate',
      },
      agentes_debate: {
        type: 'array',
        description: 'Lista de configurações de agentes para debate',
        items: {
          type: 'object',
          properties: {
            nome: { type: 'string' },
            papel: { type: 'string' },
            descricao: { type: 'string' },
          },
        },
      },
      rodadas: {
        type: 'integer',
        description: 'Número de rodadas no debate',
        minimum: 1,
        maximum: 10,
      },
      
      // Parâmetros para workflow
      agentes_workflow: {
        type: 'array',
        description: 'Lista de IDs de agentes para workflow',
        items: { type: 'string' },
      },
      paralelo: {
        type: 'boolean',
        description: 'Executar agentes em paralelo (padrão: sequencial)',
      },
      
      // Opções adicionais
      opcoes: {
        type: 'object',
        description: 'Opções adicionais em JSON',
        additionalProperties: true,
      },
    },
    required: ['acao'],
  },
  
  async execute(args) {
    const {
      acao,
      agent_id,
      tarefa,
      repositorio,
      pacote,
      url,
      caminho,
      branch,
      sub_caminho,
      nome,
      sandbox_id,
      codigo,
      modulo,
      framework,
      topico,
      agentes_debate,
      rodadas,
      agentes_workflow,
      paralelo,
      opcoes,
      ...rest
    } = args;

    try {
      switch (acao) {
        // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
        // LISTAGEM
        // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
        case 'listar':
          return listarTodos();
        
        case 'listar_externos':
          return listarPorTipo('external');
        
        case 'listar_internos':
          return listarPorTipo('internal');
        
        // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
        // DETALHES
        // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
        case 'detalhes':
          return obtemDetalhes(agent_id);
        
        // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
        // CARREGAMENTO E ATIVAÇÃO
        // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
        case 'carregar':
          return carregarAgente(agent_id);
        
        case 'descarregar':
          return descarregarAgente(agent_id);
        
        case 'ativar':
          return ativarAgente(agent_id);
        
        case 'desativar':
          return desativarAgente(agent_id);
        
        // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
        // EXECUÇÃO
        // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
        case 'executar':
          return executarAgente(agent_id, tarefa, opcoes);
        
        // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
        // IMPORTAÇÃO
        // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
        case 'importar_github':
          return importarDoGitHub(repositorio, branch, sub_caminho, nome, opcoes);
        
        case 'importar_npm':
          return importarDoNpm(pacote, opcoes);
        
        case 'importar_url':
          return importarDaUrl(url, nome, opcoes);
        
        case 'importar_local':
          return importarLocal(caminho, nome, opcoes);
        
        // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
        // REMOÇÃO E ATUALIZAÇÃO
        // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
        case 'remover':
          return removerAgente(agent_id);
        
        case 'atualizar':
          return atualizarAgente(agent_id);
        
        case 'status':
          return obterStatus(agent_id);
        
        // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
        // SANDBOX
        // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
        case 'sandbox_listar':
          return listarSandboxes();
        
        case 'sandbox_criar':
          return criarSandbox(agent_id, nome, opcoes);
        
        case 'sandbox_remover':
          return removerSandbox(sandbox_id);
        
        case 'sandbox_executar':
          return executarNoSandbox(sandbox_id, codigo, modulo, opcoes);
        
        // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
        // FRAMEWORKS
        // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
        case 'frameworks':
          return listarFrameworks();
        
        case 'executar_framework':
          return executarComFramework(framework, tarefa, agentes_debate, opcoes);
        
        case 'debate':
          return criarDebate(framework, topico, agentes_debate, rodadas, opcoes);
        
        case 'workflow':
          return executarWorkflow(agentes_workflow, tarefa, paralelo, opcoes);
        
        // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
        // DEFAULT
        // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
        default:
          return {
            success: false,
            error: `Ação desconhecida: ${acao}. Ações disponíveis: listar, listar_externos, listar_internos, detalhes, carregar, descarregar, ativar, desativar, executar, importar_github, importar_npm, importar_url, importar_local, remover, atualizar, status, sandbox_listar, sandbox_criar, sandbox_remover, sandbox_executar, frameworks, executar_framework, debate, workflow`,
          };
      }
    } catch (err) {
      console.error('[agentes_externos] Erro:', err);
      return {
        success: false,
        error: err.message,
        stack: process.env.NODE_ENV === 'development' ? err.stack : undefined,
      };
    }
  },
};

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// FUNÇÕES DE LISTAGEM
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

function listarTodos() {
  const agentes = registry.list();
  
  return {
    success: true,
    total: agentes.length,
    agentes: agentes.map(a => formatarAgente(a)),
    resumo: {
      internos: agentes.filter(a => a.type === 'internal').length,
      externos: agentes.filter(a => a.type === 'external').length,
      adapters: agentes.filter(a => a.type === 'adapter').length,
      plugins: agentes.filter(a => a.type === 'plugin').length,
    },
  };
}

function listarPorTipo(tipo) {
  const agentes = registry.list({ type: tipo });
  
  return {
    success: true,
    tipo,
    total: agentes.length,
    agentes: agentes.map(a => formatarAgente(a)),
  };
}

function formatarAgente(agente) {
  return {
    id: agente.id,
    nome: agente.name,
    tipo: agente.type,
    status: agente.status,
    descricao: agente.description,
    versao: agente.version,
    criado_em: agente.createdAt,
    atualizado_em: agente.updatedAt,
    fonte: agente.source,
    framework: agente.framework,
  };
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// FUNÇÕES DE DETALHES
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

function obtemDetalhes(agentId) {
  const agente = registry.get(agentId);
  
  if (!agente) {
    return {
      success: false,
      error: `Agente ${agentId} não encontrado`,
    };
  }
  
  return {
    success: true,
    agente: {
      ...formatarAgente(agente),
      manifesto: agente.manifest,
      permissões: agente.permissions,
      dependências: agente.dependencies,
      config: agente.config,
    },
  };
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// FUNÇÕES DE CARREGAMENTO
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

async function carregarAgente(agentId) {
  try {
    const agente = await registry.load(agentId);
    return {
      success: true,
      mensagem: `Agente ${agentId} carregado com sucesso`,
      agente: formatarAgente(registry.get(agentId)),
    };
  } catch (err) {
    return {
      success: false,
      error: `Falha ao carregar agente ${agentId}: ${err.message}`,
    };
  }
}

async function descarregarAgente(agentId) {
  try {
    const result = registry.unload(agentId);
    return {
      success: result,
      mensagem: result ? `Agente ${agentId} descarregado` : `Agente ${agentId} não encontrado`,
    };
  } catch (err) {
    return {
      success: false,
      error: `Falha ao descarregar agente ${agentId}: ${err.message}`,
    };
  }
}

async function ativarAgente(agentId) {
  try {
    const agente = await registry.activate(agentId);
    return {
      success: true,
      mensagem: `Agente ${agentId} ativo`,
      agente: formatarAgente(registry.get(agentId)),
    };
  } catch (err) {
    return {
      success: false,
      error: `Falha ao ativar agente ${agentId}: ${err.message}`,
    };
  }
}

async function desativarAgente(agentId) {
  try {
    const result = registry.deactivate(agentId);
    return {
      success: result,
      mensagem: result ? `Agente ${agentId} desativado` : `Agente ${agentId} não encontrado`,
    };
  } catch (err) {
    return {
      success: false,
      error: `Falha ao desativar agente ${agentId}: ${err.message}`,
    };
  }
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// FUNÇÕES DE EXECUÇÃO
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

async function executarAgente(agentId, tarefa, opcoes = {}) {
  if (!tarefa) {
    return {
      success: false,
      error: 'Tarefa é obrigatória para execução',
    };
  }
  
  try {
    const result = await registry.execute(agentId, tarefa, opcoes);
    return {
      success: true,
      agente: agentId,
      tarefa,
      resultado: result,
    };
  } catch (err) {
    return {
      success: false,
      error: `Falha ao executar agente ${agentId}: ${err.message}`,
    };
  }
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// FUNÇÕES DE IMPORTAÇÃO
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

async function importarDoGitHub(repositorio, branch, subCaminho, nome, opcoes = {}) {
  if (!repositorio) {
    return {
      success: false,
      error: 'Repositório é obrigatório (formato: owner/repo)'
    };
  }
  
  try {
    const agent = await externalLoader.importFromGitHub({
      repo: repositorio,
      branch,
      subPath: subCaminho,
      name: nome,
      overrides: opcoes,
    });
    
    return {
      success: true,
      mensagem: `Agente importado do GitHub: ${repositorio}`,
      agente: formatarAgente(agent),
    };
  } catch (err) {
    return {
      success: false,
      error: `Falha ao importar do GitHub: ${err.message}`,
    };
  }
}

async function importarDoNpm(pacote, opcoes = {}) {
  if (!pacote) {
    return {
      success: false,
      error: 'Pacote npm é obrigatório'
    };
  }
  
  try {
    const agent = await externalLoader.importFromNpm({
      package: pacote,
      overrides: opcoes,
    });
    
    return {
      success: true,
      mensagem: `Agente importado do npm: ${pacote}`,
      agente: formatarAgente(agent),
    };
  } catch (err) {
    return {
      success: false,
      error: `Falha ao importar do npm: ${err.message}`,
    };
  }
}

async function importarDaUrl(url, nome, opcoes = {}) {
  if (!url) {
    return {
      success: false,
      error: 'URL é obrigatória'
    };
  }
  
  try {
    const agent = await externalLoader.importFromUrl({
      url,
      name: nome,
      overrides: opcoes,
    });
    
    return {
      success: true,
      mensagem: `Agente importado da URL: ${url}`,
      agente: formatarAgente(agent),
    };
  } catch (err) {
    return {
      success: false,
      error: `Falha ao importar da URL: ${err.message}`,
    };
  }
}

async function importarLocal(caminho, nome, opcoes = {}) {
  if (!caminho) {
    return {
      success: false,
      error: 'Caminho é obrigatório'
    };
  }
  
  try {
    const agent = await externalLoader.importFromLocal({
      path: caminho,
      name: nome,
      overrides: opcoes,
    });
    
    return {
      success: true,
      mensagem: `Agente importado do path local: ${caminho}`,
      agente: formatarAgente(agent),
    };
  } catch (err) {
    return {
      success: false,
      error: `Falha ao importar do path local: ${err.message}`,
    };
  }
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// FUNÇÕES DE REMOÇÃO E ATUALIZAÇÃO
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

async function removerAgente(agentId) {
  try {
    const result = await externalLoader.remove(agentId);
    return {
      success: result,
      mensagem: result ? `Agente ${agentId} removido` : `Agente ${agentId} não encontrado`,
    };
  } catch (err) {
    return {
      success: false,
      error: `Falha ao remover agente ${agentId}: ${err.message}`,
    };
  }
}

async function atualizarAgente(agentId) {
  try {
    const result = await externalLoader.update(agentId);
    return {
      success: result,
      mensagem: result ? `Agente ${agentId} atualizado` : `Agente ${agentId} não encontrado ou não é do GitHub`,
    };
  } catch (err) {
    return {
      success: false,
      error: `Falha ao atualizar agente ${agentId}: ${err.message}`,
    };
  }
}

async function obterStatus(agentId) {
  try {
    const status = await externalLoader.status(agentId);
    return {
      success: true,
      agente: agentId,
      ...status,
    };
  } catch (err) {
    return {
      success: false,
      error: `Falha ao obter status do agente ${agentId}: ${err.message}`,
    };
  }
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// FUNÇÕES DE SANDBOX
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

async function listarSandboxes() {
  try {
    const sandboxes = sandboxManager.listSandboxes();
    return {
      success: true,
      total: sandboxes.length,
      sandboxes,
    };
  } catch (err) {
    return {
      success: false,
      error: `Falha ao listar sandboxes: ${err.message}`,
    };
  }
}

async function criarSandbox(agentId, nome, opcoes = {}) {
  try {
    const sandbox = await sandboxManager.createSandbox({
      agentId,
      name: nome,
      config: opcoes,
    });
    
    return {
      success: true,
      mensagem: `Sandbox criado com sucesso`,
      sandbox: {
        id: sandbox.id,
        agentId: sandbox.agentId,
        path: sandbox.path,
        criado_em: sandbox.createdAt,
      },
    };
  } catch (err) {
    return {
      success: false,
      error: `Falha ao criar sandbox: ${err.message}`,
    };
  }
}

async function removerSandbox(sandboxId) {
  try {
    const result = await sandboxManager.destroySandbox(sandboxId);
    return {
      success: result,
      mensagem: result ? `Sandbox ${sandboxId} removido` : `Sandbox ${sandboxId} não encontrado`,
    };
  } catch (err) {
    return {
      success: false,
      error: `Falha ao remover sandbox ${sandboxId}: ${err.message}`,
    };
  }
}

async function executarNoSandbox(sandboxId, codigo, modulo, opcoes = {}) {
  try {
    let result;
    
    if (codigo) {
      result = await sandboxManager.executeInSandbox({
        sandboxId,
        code: codigo,
        timeout: opcoes.timeout,
      });
    } else if (modulo) {
      result = await sandboxManager.executeModuleInSandbox({
        sandboxId,
        modulePath: modulo,
      });
    } else {
      return {
        success: false,
        error: 'É necessário fornecer código ou módulo para execução no sandbox',
      };
    }
    
    return {
      success: result.success,
      sandbox_id: sandboxId,
      ...result,
    };
  } catch (err) {
    return {
      success: false,
      error: `Falha ao executar no sandbox ${sandboxId}: ${err.message}`,
    };
  }
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// FUNÇÕES DE FRAMEWORKS
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

function listarFrameworks() {
  return {
    success: true,
    frameworks: orchestrator.getAvailableFrameworks(),
    descrição: 'Frameworks de multi-agentes disponíveis para integração',
  };
}

async function executarComFramework(framework, tarefa, agentes = [], opcoes = {}) {
  if (!framework) {
    return {
      success: false,
      error: 'Framework é obrigatório',
    };
  }
  
  if (!tarefa) {
    return {
      success: false,
      error: 'Tarefa é obrigatória',
    };
  }
  
  try {
    const result = await orchestrator.executeWithFramework({
      framework,
      task: tarefa,
      agents: agentes,
      ...opcoes,
    });
    
    return {
      success: true,
      framework,
      tarefa,
      ...result,
    };
  } catch (err) {
    return {
      success: false,
      error: `Falha ao executar com ${framework}: ${err.message}`,
    };
  }
}

async function criarDebate(framework, topico, agentes = [], rodadas = 3, opcoes = {}) {
  if (!topico) {
    return {
      success: false,
      error: 'Tópico é obrigatório para debate',
    };
  }
  
  if (agentes.length < 2) {
    return {
      success: false,
      error: 'São necessários pelo menos 2 agentes para um debate',
    };
  }
  
  try {
    const result = await orchestrator.debateWithFramework({
      framework: framework || 'crewai',
      topic: topico,
      agents: agentes,
      rounds: rodadas,
      ...opcoes,
    });
    
    return {
      success: true,
      framework: framework || 'crewai',
      ...result,
    };
  } catch (err) {
    return {
      success: false,
      error: `Falha ao criar debate: ${err.message}`,
    };
  }
}

async function executarWorkflow(agentes = [], tarefa, paralelo = false, opcoes = {}) {
  if (!agentes.length) {
    return {
      success: false,
      error: 'É necessário fornecer pelo menos um agente',
    };
  }
  
  if (!tarefa) {
    return {
      success: false,
      error: 'Tarefa é obrigatória',
    };
  }
  
  try {
    const result = await orchestrator.executeAgentWorkflow({
      agents: agentes,
      task: tarefa,
      parallel: paralelo,
      ...opcoes,
    });
    
    return {
      success: true,
      ...result,
    };
  } catch (err) {
    return {
      success: false,
      error: `Falha ao executar workflow: ${err.message}`,
    };
  }
}
