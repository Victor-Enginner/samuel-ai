/**
 * Estágio de Integração com Agentes Externos
 * 
 * Este estágio:
 *   - Detecta pedidos para usar agentes externos
 *   - Carrega e executa agentes conforme necessário
 *   - Integra com frameworks multi-agentes (AutoGen, CrewAI, LangGraph)
 *   - Gerencia sandboxing para código não confiável
 */

import { registry } from '../agents/registry.js';
import { orchestrator } from '../agents/index.js';
import externalLoader from '../agents/external/externalLoader.js';
import sandboxManager from '../agents/external/sandbox/sandboxManager.js';
import { trackEvent } from '../learning/index.js';
import { logger } from '../monitor/logger.js';

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// PADRÕES DE DETECÇÃO
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

// Padrões para detectar pedidos de agentes externos
const AGENT_PATTERNS = {
  // Importação
  import_github: /(?:use|carregue|importe|instale|adicione)\s+(?:o\s+)?(?:agente|repo|reposit[oó]rio)\s+(?:do\s+)?(?:github|git)\s+(?:em|no|de|:)?\s*["']?([a-zA-Z0-9_\-]+\/[a-zA-Z0-9_\-\.]+)["']?/i,
  import_npm: /(?:use|carregue|importe|instale|adicione)\s+(?:o\s+)?(?:agente|pacote|package|npm)\s+(?::|\"|\')([a-zA-Z0-9_\-@\/\.]+)["']?/i,
  import_url: /(?:use|carregue|importe|baixe)\s+(?:o\s+)?(?:agente|c[oó]digo|script|m[oó]dulo)\s+(?:de|em|do|:)?\s*["']?(https?:\/\/[^\s"']+)["']?/i,
  
  // Execução de agente específico
  execute_agent: /(?:use|chame|execute|rode|invoque)\s+(?:o\s+)?(?:agente|agent)\s+["']?([a-zA-Z0-9_\-]+)["']?/i,
  
  // Multi-agentes
  multi_agent: /(?:cri[ae]|fa[cç][aá]|inici[ae])\s+(?:um|o|uma)?\s*(?:debate|discuss[aã]o|brainstorm(ing)?|reuni[aã]o|team|grupo|workflow)\s+(?:de|com|entre)?\s*(?:v[áa]rios|m[úu]ltiplos)?\s*(?:agentes|agents)/i,
  
  // Framework específico
  framework: /(?:use|carregue|execute)\s+(?:com\s+|no\s+|o\s+)?(autogen|crewai|crew\s*ai|langgraph|lang\s*graph)/i,
  
  // Sandbox
  sandbox: /(?:cri[ae]|use|execute)\s+(?:um|o|uma)?\s*(?:sandbox|ambiente\s+isolado|caixa\s+de\s+areia)/i,
  
  // Listagem
  list_agents: /(?:list[ae]|mostre|veja|quais\s+s[ãa]o)\s+(?:os\s+)?(?:agentes|agents|ferramentas\s+externas)/i,
  
  // Gerenciamento
  manage_agent: /(?:ativ[ae]|desativ[ae]|remov[ae]|apag[ue]|delet[ae])\s+(?:o\s+)?(?:agente|agent)\s+["']?([a-zA-Z0-9_\-]+)["']?/i,
};

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// FUNÇÃO PRINCIPAL DO ESTÁGIO
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Estágio de integração com agentes externos
 * Detecta e executa pedidos relacionados a multi-agentes
 */
export async function agentIntegration(ctx) {
  const { userMessage, sessionId, effectiveMessage, intent, plan } = ctx;
  
  // Verificar se já há um plano que envolve agentes externos
  if (plan?.agentMode === 'external' || plan?.multiAgent) {
    const result = await executeAgentPlan(ctx, plan);
    if (result?.continue === false) {
      return result;
    }
  }
  
  // Detectar padrões de agentes na mensagem
  const detection = detectAgentRequest(effectiveMessage || userMessage);
  
  if (!detection) {
    // Nenhum padrão detectado, continuar pipeline normal
    return {};
  }
  
  // Processar conforme o tipo de pedido
  const result = await handleAgentRequest(detection, ctx);
  
  if (result) {
    // Se tivermos um resultado, retorná-lo
    return {
      continue: false,
      result,
      context: {
        agentMode: 'external',
        ...result.context,
      },
    };
  }
  
  // Se não processado, continuar pipeline
  return {};
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// DETECÇÃO DE PADRÕES
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Detectar pedido relacionado a agentes
 */
function detectAgentRequest(message) {
  const normalized = message.toLowerCase();
  
  // Verificar cada padrão
  for (const [type, pattern] of Object.entries(AGENT_PATTERNS)) {
    const match = message.match(pattern);
    if (match) {
      return {
        type,
        match,
        params: extractParams(type, match, message),
      };
    }
  }
  
  return null;
}

/**
 * Extrair parâmetros do match
 */
function extractParams(type, match, message) {
  const params = {};
  
  switch (type) {
    case 'import_github':
      params.repo = match[1] || extractRepoFromMessage(message);
      break;
    case 'import_npm':
      params.package = match[1] || extractPackageFromMessage(message);
      break;
    case 'import_url':
      params.url = match[1] || extractUrlFromMessage(message);
      break;
    case 'execute_agent':
      params.agentId = match[1];
      params.task = extractTaskFromMessage(message);
      break;
    case 'multi_agent':
      params.topic = extractTopicFromMessage(message);
      params.action = 'debate';
      break;
    case 'framework':
      params.framework = match[1];
      params.task = extractTaskFromMessage(message);
      break;
    case 'manage_agent':
      params.agentId = match[1];
      params.action = extractActionFromMessage(message);
      break;
  }
  
  return params;
}

/**
 * Extrair repositório do GitHub da mensagem
 */
function extractRepoFromMessage(message) {
  // Padrões: "use o agente do microsoft/autogen", "importe o repo john/doe-agent"
  const patterns = [
    /(?:github\.com\/|git@github\.com:)?([a-zA-Z0-9_\-]+\/[a-zA-Z0-9_\-\.]+)/i,
    /["']([a-zA-Z0-9_\-]+\/[a-zA-Z0-9_\-\.]+)["']/i,
  ];
  
  for (const pattern of patterns) {
    const match = message.match(pattern);
    if (match) return match[1];
  }
  
  return null;
}

/**
 * Extrair pacote npm da mensagem
 */
function extractPackageFromMessage(message) {
  const patterns = [
    /(?:npm\s+install\s+|yarn\s+add\s+|pnpm\s+add\s+)?([a-zA-Z0-9_\-@\/\.]+)/i,
    /["']([a-zA-Z0-9_\-@\/\.]+)["']/i,
  ];
  
  for (const pattern of patterns) {
    const match = message.match(pattern);
    if (match) return match[1];
  }
  
  return null;
}

/**
 * Extrair URL da mensagem
 */
function extractUrlFromMessage(message) {
  const urlPattern = /(https?:\/\/[^\s"'<>\]\)]+)/i;
  const match = message.match(urlPattern);
  return match ? match[1] : null;
}

/**
 * Extrair tarefa da mensagem
 */
function extractTaskFromMessage(message) {
  // Remover o comando de execução e pegar o resto
  const cleaned = message
    .replace(/(?:use|chame|execute|rode|invoque)\s+(?:o\s+)?(?:agente|agent)[\s"'].*?[\s"']/i, '')
    .trim();
  
  return cleaned || null;
}

/**
 * Extrair tópico para debate
 */
function extractTopicFromMessage(message) {
  // Procurar por "sobre", "sobre o tema", "do tópico", etc.
  const patterns = [
    /(?:sobre|do|no|para\s+o\s+)?(?:t[oó]pico|tema|assunto|quest[ãa]o)\s+["']?([^"'\.\?]+)["']?/i,
    /(?:cri[ae]|fa[cç][aá]|inici[ae])\s+(?:um|o|uma)?\s*(?:debate|discuss[aã]o|brainstorm)\s+(?:sobre|do|no)?\s*([^\.\?]+)/i,
  ];
  
  for (const pattern of patterns) {
    const match = message.match(pattern);
    if (match) return match[1].trim();
  }
  
  return null;
}

/**
 * Extrair ação de gerenciamento
 */
function extractActionFromMessage(message) {
  const actions = ['ativar', 'ative', 'active', 'desativar', 'desative', 'disable', 'remover', 'remova', 'delete', 'apagar', 'apague'];
  
  const normalized = message.toLowerCase();
  for (const action of actions) {
    if (normalized.includes(action)) {
      return action;
    }
  }
  
  return null;
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// PROCESSAMENTO DE PEDIDOS
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Processar pedido de agente
 */
async function handleAgentRequest(detection, ctx) {
  const { type, params } = detection;
  const { userMessage, sessionId, onUpdate } = ctx;
  
  try {
    logger.info(`[AgentIntegration] Detected request: ${type}`, { params, sessionId });
    
    switch (type) {
      case 'import_github':
        return await handleImportGitHub(params, ctx);
      
      case 'import_npm':
        return await handleImportNpm(params, ctx);
      
      case 'import_url':
        return await handleImportUrl(params, ctx);
      
      case 'execute_agent':
        return await handleExecuteAgent(params, ctx);
      
      case 'multi_agent':
        return await handleMultiAgent(params, ctx);
      
      case 'framework':
        return await handleFramework(params, ctx);
      
      case 'list_agents':
        return await handleListAgents(ctx);
      
      case 'manage_agent':
        return await handleManageAgent(params, ctx);
      
      case 'sandbox':
        return await handleSandbox(params, ctx);
      
      default:
        return null;
    }
  } catch (err) {
    logger.error(`[AgentIntegration] Error handling ${type}:`, err);
    return {
      message: `Desculpe, houve um erro ao processar o pedido de agente: ${err.message}`,
      toolsUsed: [],
    };
  }
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// HANDLERS ESPECÍFICOS
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Importar agente do GitHub
 */
async function handleImportGitHub(params, ctx) {
  const { repo } = params;
  const { userMessage, sessionId, onUpdate } = ctx;
  
  if (!repo) {
    return {
      message: 'Não consegi identificar o repositório. Por favor, especifique o repositório do GitHub no formato: "owner/repo"',
      toolsUsed: [],
    };
  }
  
  onUpdate?.({ type: 'agent_import_start', repo });
  
  try {
    const agent = await externalLoader.importFromGitHub({ repo });
    
    onUpdate?.({ type: 'agent_import_complete', agentId: agent.id });
    trackEvent('agent_import', { type: 'github', repo, agentId: agent.id });
    
    return {
      message: `✅ Agente importado com sucesso do repositório **${repo}**!\n\nID do agente: **${agent.id}**\nNome: **${agent.name}**\nDescrição: ${agent.description}\n\nUse "executar agente ${agent.id}" para usá-lo.`,
      toolsUsed: [{ name: 'agentes_externos', action: 'importar_github' }],
      context: {
        importedAgent: agent.id,
        repo,
      },
    };
  } catch (err) {
    return {
      message: `❌ Falha ao importar repositório **${repo}**: ${err.message}`,
      toolsUsed: [],
    };
  }
}

/**
 * Importar agente do npm
 */
async function handleImportNpm(params, ctx) {
  const { package: pkg } = params;
  const { userMessage, sessionId, onUpdate } = ctx;
  
  if (!pkg) {
    return {
      message: 'Não consegi identificar o pacote npm. Por favor, especifique o nome do pacote.',
      toolsUsed: [],
    };
  }
  
  onUpdate?.({ type: 'agent_import_start', package: pkg });
  
  try {
    const agent = await externalLoader.importFromNpm({ package: pkg });
    
    onUpdate?.({ type: 'agent_import_complete', agentId: agent.id });
    trackEvent('agent_import', { type: 'npm', package: pkg, agentId: agent.id });
    
    return {
      message: `✅ Agente importado com sucesso do pacote npm **${pkg}**!\n\nID do agente: **${agent.id}**\nNome: **${agent.name}**\nDescrição: ${agent.description}\n\nUse "executar agente ${agent.id}" para usá-lo.`,
      toolsUsed: [{ name: 'agentes_externos', action: 'importar_npm' }],
      context: {
        importedAgent: agent.id,
        package: pkg,
      },
    };
  } catch (err) {
    return {
      message: `❌ Falha ao importar pacote **${pkg}**: ${err.message}`,
      toolsUsed: [],
    };
  }
}

/**
 * Importar agente de URL
 */
async function handleImportUrl(params, ctx) {
  const { url } = params;
  const { userMessage, sessionId, onUpdate } = ctx;
  
  if (!url) {
    return {
      message: 'Não consegi identificar a URL. Por favor, forneça um link válido.',
      toolsUsed: [],
    };
  }
  
  onUpdate?.({ type: 'agent_import_start', url });
  
  try {
    const agent = await externalLoader.importFromUrl({ url });
    
    onUpdate?.({ type: 'agent_import_complete', agentId: agent.id });
    trackEvent('agent_import', { type: 'url', url, agentId: agent.id });
    
    return {
      message: `✅ Agente importado com sucesso da URL **${url}**!\n\nID do agente: **${agent.id}**\nNome: **${agent.name}**\nDescrição: ${agent.description}\n\nUse "executar agente ${agent.id}" para usá-lo.`,
      toolsUsed: [{ name: 'agentes_externos', action: 'importar_url' }],
      context: {
        importedAgent: agent.id,
        url,
      },
    };
  } catch (err) {
    return {
      message: `❌ Falha ao importar da URL **${url}**: ${err.message}`,
      toolsUsed: [],
    };
  }
}

/**
 * Executar agente específico
 */
async function handleExecuteAgent(params, ctx) {
  const { agentId, task } = params;
  const { userMessage, sessionId, onUpdate } = ctx;
  
  if (!agentId) {
    return {
      message: 'Não consegi identificar o agente. Por favor, especifique o ID do agente.',
      toolsUsed: [],
    };
  }
  
  // Se não houver tarefa explícita, usar a mensagem do usuário
  const finalTask = task || userMessage;
  
  if (!finalTask) {
    return {
      message: 'Qual tarefa o agente deve executar?',
      toolsUsed: [],
    };
  }
  
  onUpdate?.({ type: 'agent_execute_start', agentId, task: finalTask });
  
  try {
    const result = await registry.execute(agentId, finalTask, { sessionId });
    
    onUpdate?.({ type: 'agent_execute_complete', agentId });
    trackEvent('agent_execute', { agentId, task: finalTask.substring(0, 100) });
    
    return {
      message: `✅ Agente **${agentId}** executado com sucesso!\n\nResultado:\n${formatResult(result)}`,
      toolsUsed: [{ name: 'agentes_externos', action: 'executar', agentId }],
      context: {
        agentResult: result,
      },
    };
  } catch (err) {
    return {
      message: `❌ Falha ao executar agente **${agentId}**: ${err.message}`,
      toolsUsed: [],
    };
  }
}

/**
 * Criar debate multi-agentes
 */
async function handleMultiAgent(params, ctx) {
  const { topic, action } = params;
  const { userMessage, sessionId, onUpdate } = ctx;
  
  const finalTopic = topic || userMessage;
  
  if (!finalTopic) {
    return {
      message: 'Qual é o tópico do debate?',
      toolsUsed: [],
    };
  }
  
  onUpdate?.({ type: 'multi_agent_start', action, topic: finalTopic });
  
  try {
    // Usar agentes internos para debate (pesquisador, roteirista, etc.)
    const internalAgents = registry.list({ type: 'internal' });
    
    if (internalAgents.length < 2) {
      return {
        message: 'São necessários pelo menos 2 agentes para um debate. No momento, não há agentes suficientes disponíveis.',
        toolsUsed: [],
      };
    }
    
    // Selecionar 3 agentes para o debate
    const debateAgents = internalAgents.slice(0, 3).map(a => ({
      name: a.id,
      role: a.name,
      description: a.description,
    }));
    
    // Executar workflow de debate
    const result = await orchestrator.executeAgentWorkflow({
      agents: debateAgents.map(a => a.name),
      task: `Participar de um debate sobre: "${finalTopic}". Cada agente deve apresentar sua perspectiva única.`,
      parallel: false,
    });
    
    onUpdate?.({ type: 'multi_agent_complete' });
    trackEvent('multi_agent_debate', { topic: finalTopic.substring(0, 100), agentCount: debateAgents.length });
    
    return {
      message: `✅ Debate sobre **"${finalTopic}"** concluído!\n\nAgentes participantes:\n${debateAgents.map(a => `- **${a.name}** (${a.role})`).join('\n')}\n\nResultados:\n${formatWorkflowResult(result)}`,
      toolsUsed: [{ name: 'agentes_externos', action: 'workflow' }],
      context: {
        debateResult: result,
      },
    };
  } catch (err) {
    return {
      message: `❌ Falha ao criar debate: ${err.message}`,
      toolsUsed: [],
    };
  }
}

/**
 * Executar com framework específico
 */
async function handleFramework(params, ctx) {
  const { framework, task } = params;
  const { userMessage, sessionId, onUpdate } = ctx;
  
  if (!framework) {
    return {
      message: 'Qual framework deseja usar? Opções: autogen, crewai, langgraph',
      toolsUsed: [],
    };
  }
  
  const finalTask = task || userMessage;
  
  if (!finalTask) {
    return {
      message: 'Qual tarefa deve ser executada?',
      toolsUsed: [],
    };
  }
  
  onUpdate?.({ type: 'framework_execute_start', framework, task: finalTask });
  
  try {
    const result = await orchestrator.executeWithFramework({
      framework,
      task: finalTask,
    });
    
    onUpdate?.({ type: 'framework_execute_complete', framework });
    trackEvent('framework_execute', { framework, task: finalTask.substring(0, 100) });
    
    return {
      message: `✅ Tarefa executada com **${framework}**!\n\nResultado:\n${formatResult(result)}`,
      toolsUsed: [{ name: 'agentes_externos', action: 'executar_framework', framework }],
      context: {
        frameworkResult: result,
      },
    };
  } catch (err) {
    return {
      message: `❌ Falha ao executar com **${framework}**: ${err.message}`,
      toolsUsed: [],
    };
  }
}

/**
 * Listar agentes
 */
async function handleListAgents(ctx) {
  const { sessionId } = ctx;
  
  try {
    const agentes = registry.list();
    
    const formatted = agentes.map(a => {
      return `**${a.id}** (${a.type}) - ${a.name}\n  → ${a.description}\n  → Status: ${a.status}`;
    }).join('\n\n');
    
    trackEvent('agent_list', { count: agentes.length });
    
    return {
      message: `📋 **Agentes Disponíveis (${agentes.length})**\n\n${formatted}\n\nUse "executar agente <ID>" para executar um agente específico.`,
      toolsUsed: [{ name: 'agentes_externos', action: 'listar' }],
    };
  } catch (err) {
    return {
      message: `❌ Falha ao listar agentes: ${err.message}`,
      toolsUsed: [],
    };
  }
}

/**
 * Gerenciar agente
 */
async function handleManageAgent(params, ctx) {
  const { agentId, action: rawAction } = params;
  const { userMessage, sessionId, onUpdate } = ctx;
  
  if (!agentId) {
    return {
      message: 'Qual agente deseja gerenciar? Por favor, especifique o ID do agente.',
      toolsUsed: [],
    };
  }
  
  // Normalizar ação
  const action = rawAction?.toLowerCase();
  const actionsMap = {
    'ativar': 'activate',
    'ative': 'activate',
    'active': 'activate',
    'desativar': 'deactivate',
    'desative': 'deactivate',
    'disable': 'deactivate',
    'remover': 'remove',
    'remova': 'remove',
    'delete': 'remove',
    'apagar': 'remove',
    'apague': 'remove',
  };
  
  const mappedAction = actionsMap[action] || 'activate';
  
  onUpdate?.({ type: 'agent_manage_start', agentId, action: mappedAction });
  
  try {
    let result;
    
    switch (mappedAction) {
      case 'activate':
        await registry.activate(agentId);
        result = `Agente **${agentId}** ativado com sucesso!`;
        break;
      case 'deactivate':
        registry.deactivate(agentId);
        result = `Agente **${agentId}** desativado com sucesso!`;
        break;
      case 'remove':
        await externalLoader.remove(agentId);
        result = `Agente **${agentId}** removido com sucesso!`;
        break;
      default:
        return {
          message: `Ação desconhecida: ${rawAction}`,
          toolsUsed: [],
        };
    }
    
    onUpdate?.({ type: 'agent_manage_complete', agentId, action: mappedAction });
    trackEvent('agent_manage', { agentId, action: mappedAction });
    
    return {
      message: `✅ ${result}`,
      toolsUsed: [{ name: 'agentes_externos', action: mappedAction, agentId }],
    };
  } catch (err) {
    return {
      message: `❌ Falha ao ${rawAction} agente **${agentId}**: ${err.message}`,
      toolsUsed: [],
    };
  }
}

/**
 * Gerenciar sandbox
 */
async function handleSandbox(params, ctx) {
  const { userMessage, sessionId, onUpdate } = ctx;
  
  // Por enquanto, apenas listar sandboxes
  try {
    const sandboxes = sandboxManager.listSandboxes();
    
    if (!sandboxes.length) {
      return {
        message: 'Não há sandboxes ativos no momento.',
        toolsUsed: [{ name: 'agentes_externos', action: 'sandbox_listar' }],
      };
    }
    
    const formatted = sandboxes.map(s => {
      return `**${s.id}** - Criado: ${s.createdAt}\n  → Agente: ${s.agentId || 'Nenhum'}`;
    }).join('\n\n');
    
    return {
      message: `🏗️ **Sandboxes Ativos (${sandboxes.length})**\n\n${formatted}`,
      toolsUsed: [{ name: 'agentes_externos', action: 'sandbox_listar' }],
    };
  } catch (err) {
    return {
      message: `❌ Falha ao listar sandboxes: ${err.message}`,
      toolsUsed: [],
    };
  }
}

/**
 * Executar plano de agente
 */
async function executeAgentPlan(ctx, plan) {
  const { agentMode, multiAgent, agents, task, framework, ...rest } = plan;
  const { sessionId, onUpdate } = ctx;
  
  try {
    if (multiAgent && agents?.length) {
      onUpdate?.({ type: 'multi_agent_execute_start', agents, task });
      
      const result = await orchestrator.executeAgentWorkflow({
        agents,
        task,
        parallel: rest.parallel || false,
      });
      
      onUpdate?.({ type: 'multi_agent_execute_complete' });
      
      return {
        continue: false,
        result: {
          message: `✅ Workflow multi-agentes concluído!\n\n${formatWorkflowResult(result)}`,
          toolsUsed: [{ name: 'agentes_externos', action: 'workflow' }],
        },
        context: {
          workflowResult: result,
        },
      };
    }
    
    if (framework) {
      onUpdate?.({ type: 'framework_execute_start', framework, task });
      
      const result = await orchestrator.executeWithFramework({
        framework,
        task,
      });
      
      onUpdate?.({ type: 'framework_execute_complete', framework });
      
      return {
        continue: false,
        result: {
          message: `✅ Tarefa executada com **${framework}**!\n\n${formatResult(result)}`,
          toolsUsed: [{ name: 'agentes_externos', action: 'executar_framework', framework }],
        },
        context: {
          frameworkResult: result,
        },
      };
    }
    
    return null;
  } catch (err) {
    logger.error('[AgentIntegration] Error executing plan:', err);
    return {
      continue: false,
      result: {
        message: `❌ Falha ao executar plano de agente: ${err.message}`,
        toolsUsed: [],
      },
    };
  }
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// FORMATAÇÃO DE RESULTADOS
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Format result for display
 */
function formatResult(result) {
  if (!result) return 'Nenhum resultado retornado';
  
  if (typeof result === 'string') return result;
  
  if (result.content) return result.content;
  if (result.message) return result.message;
  if (result.summary) return result.summary;
  if (result.finalOutput) return result.finalOutput;
  
  return JSON.stringify(result, null, 2);
}

/**
 * Format workflow result for display
 */
function formatWorkflowResult(result) {
  if (!result) return 'Nenhum resultado';
  
  if (result.summary) return result.summary;
  
  const parts = [];
  
  if (result.agents) {
    parts.push(`**Agentes:** ${result.agents.join(', ')}`);
  }
  
  if (result.results) {
    result.results.forEach((r, i) => {
      parts.push(`**Agente ${i + 1}:** ${formatResult(r.result || r)}`);
    });
  }
  
  if (result.result) {
    parts.push(`**Resultado:** ${formatResult(result.result)}`);
  }
  
  return parts.join('\n\n');
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// EXPORT
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

export { AGENT_PATTERNS, detectAgentRequest };
