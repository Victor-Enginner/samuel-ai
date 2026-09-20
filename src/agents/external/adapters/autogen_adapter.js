/**
 * AutoGen Adapter — Adapter para Microsoft AutoGen
 * 
 * Permite usar agentes AutoGen como parte do sistema multi-agentes do Samuel AI.
 * 
 * Requisitos:
 *   - @microsoft/autogen instalado (npm install @microsoft/autogen)
 *   - Chave de API OpenAI ou outro provider compatível
 */

import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// CONFIGURAÇÃO PADRÃO
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const DEFAULT_CONFIG = {
  // Configuração do LLM para AutoGen
  llmConfig: {
    provider: 'openai',
    apiKey: process.env.OPENAI_API_KEY || process.env.LLM_API_KEY,
    model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
    temperature: 0.7,
  },
  // Timeout para chamadas
  timeout: 120000,
  // Número máximo de turnos em uma conversa
  maxTurns: 10,
};

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// CLASSE DO ADAPTER
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

class AutoGenAdapter {
  constructor(config = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.agents = new Map(); // Cache de agentes AutoGen instanciados
    this.conversations = new Map(); // Conversas ativas
    this._initialized = false;
    this._initPromise = null;
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // INICIALIZAÇÃO
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  async _initialize() {
    if (this._initialized) return;
    if (this._initPromise) return this._initPromise;

    this._initPromise = (async () => {
      try {
        // Tentar carregar AutoGen
        let autogen;
        try {
          autogen = await import('@microsoft/autogen');
        } catch (err) {
          // Tentar instalar se não existir
          console.warn('[AutoGen] @microsoft/autogen não encontrado. Tentando instalar...');
          const { execSync } = await import('child_process');
          execSync('npm install @microsoft/autogen', {
            stdio: 'inherit',
            shell: true,
            cwd: __dirname,
          });
          autogen = await import('@microsoft/autogen');
        }

        this.autogen = autogen;
        this._initialized = true;
        console.log('[AutoGen] Adapter inicializado com sucesso');
      } catch (err) {
        console.error('[AutoGen] Erro na inicialização:', err.message);
        throw new Error(`Failed to initialize AutoGen adapter: ${err.message}`);
      }
    })();

    return this._initPromise;
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // CRIAÇÃO DE AGENTES
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  /**
   * Criar um agente conversacional AutoGen
   * 
   * @param {Object} options - Opções do agente
   * @param {string} options.name - Nome do agente
   * @param {string} options.systemMessage - Mensagem de sistema
   * @param {string} options.model - Modelo LLM a usar
   * @param {string} options.role - Papel do agente (ex: "assistant", "user_proxy")
   * @returns {Promise<Object>} - Agente AutoGen
   */
  async createAgent(options = {}) {
    await this._initialize();

    const {
      name = 'assistant',
      systemMessage = 'You are a helpful AI assistant.',
      model = this.config.llmConfig.model,
      role = 'assistant',
      ...rest
    } = options;

    const agent = new this.autogen.AssistantAgent({
      name,
      system_message: systemMessage,
      llm_config: {
        ...this.config.llmConfig,
        model,
      },
      ...rest,
    });

    this.agents.set(name, agent);
    return agent;
  }

  /**
   * Criar um grupo de agentes AutoGen
   * 
   * @param {Array<Object>} agentConfigs - Configurações dos agentes
   * @returns {Promise<Object>} - Grupo de agentes
   */
  async createGroup(agentConfigs = []) {
    await this._initialize();

    const { GroupChat, GroupChatManager } = this.autogen;
    const agents = [];

    for (const config of agentConfigs) {
      const agent = await this.createAgent(config);
      agents.push(agent);
    }

    const groupChat = new GroupChat({
      agents,
      messages: [],
      max_round: this.config.maxTurns,
    });

    const manager = new GroupChatManager({
      groupchat: groupChat,
      llm_config: this.config.llmConfig,
    });

    return { groupChat, manager, agents };
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // EXECUÇÃO DE TAREFAS
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  /**
   * Executar uma tarefa com um agente específico
   * 
   * @param {Object} options - Opções de execução
   * @param {string} options.agentId - ID do agente
   * @param {string} options.task - Tarefa a executar
   * @param {Object} options.context - Contexto adicional
   * @returns {Promise<Object>} - Resultado da execução
   */
  async execute(options = {}) {
    await this._initialize();

    const {
      agentId = 'assistant',
      task,
      context = {},
      timeout = this.config.timeout,
    } = options;

    let agent = this.agents.get(agentId);
    if (!agent) {
      // Criar agente padrão se não existir
      agent = await this.createAgent({
        name: agentId,
        systemMessage: `You are ${agentId}. ${context.description || 'Help the user with their request.'}`,
      });
    }

    // Criar UserProxyAgent para interagir
    const { UserProxyAgent } = this.autogen;
    const userProxy = new UserProxyAgent({
      name: 'user_proxy',
      human_input_mode: 'NEVER',
      code_execution_config: false,
    });

    // Iniciar conversa
    const chatResult = await userProxy.initiate_chat(
      agent,
      task,
      {
        timeout,
        ...context,
      }
    );

    return {
      success: true,
      result: this._formatResult(chatResult),
      agentId,
      summary: chatResult.summary || 'Task completed',
    };
  }

  /**
   * Executar uma tarefa com um grupo de agentes (multi-agente)
   * 
   * @param {Object} options - Opções de execução
   * @param {Array<Object>} options.agents - Configurações dos agentes
   * @param {string} options.task - Tarefa a executar
   * @returns {Promise<Object>} - Resultado da execução multi-agente
   */
  async executeGroup(options = {}) {
    await this._initialize();

    const {
      agents: agentConfigs = [],
      task,
      timeout = this.config.timeout,
    } = options;

    const { groupChat, manager } = await this.createGroup(agentConfigs);

    // Adicionar UserProxy ao grupo
    const { UserProxyAgent } = this.autogen;
    const userProxy = new UserProxyAgent({
      name: 'user_proxy',
      human_input_mode: 'NEVER',
      code_execution_config: false,
    });

    groupChat.agents.push(userProxy);

    // Iniciar conversa do grupo
    const chatResult = await userProxy.initiate_chat(
      manager,
      task,
      {
        timeout,
      }
    );

    return {
      success: true,
      result: this._formatResult(chatResult),
      agents: agentConfigs.map(a => a.name),
      summary: chatResult.summary || 'Multi-agent task completed',
      turnCount: chatResult.chat_history?.length || 0,
    };
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // FORMATAÇÃO DE RESULTADOS
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  _formatResult(chatResult) {
    if (!chatResult) return {};

    const result = {
      raw: chatResult,
      lastMessage: null,
      messages: [],
      cost: chatResult.cost || 0,
      tokenUsage: chatResult.token_usage || {},
    };

    // Extrair mensagens do histórico
    if (chatResult.chat_history) {
      result.messages = chatResult.chat_history.map(msg => ({
        role: msg.role,
        content: msg.content,
        name: msg.name,
        timestamp: msg.timestamp,
      }));
      result.lastMessage = result.messages[result.messages.length - 1];
    }

    // Extrair último conteúdo
    if (chatResult.summary) {
      result.summary = chatResult.summary;
    }

    return result;
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // CRIAÇÃO DE AGENTES ESPECIALIZADOS
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  /**
   * Criar um agente pesquisador
   */
  async createResearcher(options = {}) {
    return this.createAgent({
      name: 'researcher',
      systemMessage: `You are a researcher agent. Your goal is to find information, verify facts, and provide well-researched answers. ${options.context || ''}`,
      model: options.model || this.config.llmConfig.model,
    });
  }

  /**
   * Criar um agente roteirista
   */
  async createWriter(options = {}) {
    return this.createAgent({
      name: 'writer',
      systemMessage: `You are a creative writer. Your goal is to create compelling narratives, scripts, and engaging content. ${options.context || ''}`,
      model: options.model || this.config.llmConfig.model,
    });
  }

  /**
   * Criar um agente analista de código
   */
  async createCodeReviewer(options = {}) {
    return this.createAgent({
      name: 'code_reviewer',
      systemMessage: `You are a code review expert. Analyze code for bugs, security issues, performance problems, and suggest improvements. ${options.context || ''}`,
      model: options.model || this.config.llmConfig.model,
    });
  }

  /**
   * Criar um agente de planejamento
   */
  async createPlanner(options = {}) {
    return this.createAgent({
      name: 'planner',
      systemMessage: `You are a strategic planner. Break down complex tasks into actionable steps. Create detailed plans with dependencies and timelines. ${options.context || ''}`,
      model: options.model || this.config.llmConfig.model,
    });
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // DEBATE MULTI-AGENTE
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  /**
   * Realizar um debate entre múltiplos agentes
   * 
   * @param {Object} options - Opções do debate
   * @param {string} options.topic - Tópico do debate
   * @param {Array<Object>} options.agents - Configurações dos agentes participantes
   * @param {number} options.rounds - Número de rodadas
   * @returns {Promise<Object>} - Resultado do debate
   */
  async debate(options = {}) {
    await this._initialize();

    const {
      topic,
      agents: agentConfigs = [],
      rounds = 5,
      timeout = this.config.timeout,
    } = options;

    if (!topic) throw new Error('Topic is required');
    if (agentConfigs.length < 2) {
      throw new Error('At least 2 agents are required for a debate');
    }

    const { GroupChat, GroupChatManager, UserProxyAgent } = this.autogen;

    // Criar agentes
    const agents = [];
    for (const config of agentConfigs) {
      const agent = await this.createAgent({
        ...config,
        systemMessage: `${config.systemMessage || ''} You are participating in a debate about: "${topic}".`,
      });
      agents.push(agent);
    }

    // Adicionar UserProxy como moderador
    const userProxy = new UserProxyAgent({
      name: 'moderator',
      human_input_mode: 'NEVER',
      code_execution_config: false,
      system_message: `You are the debate moderator. Ensure all agents have a chance to speak. The debate topic is: "${topic}".`,
    });

    const groupChat = new GroupChat({
      agents: [...agents, userProxy],
      messages: [],
      max_round: rounds,
      speaker_selection_method: 'round_robin',
    });

    const manager = new GroupChatManager({
      groupchat: groupChat,
      llm_config: this.config.llmConfig,
    });

    // Iniciar debate
    const chatResult = await userProxy.initiate_chat(
      manager,
      `Let's debate the following topic: ${topic}. Each agent should present their perspective and respond to others. The goal is to reach a well-reasoned conclusion.`,
      {
        timeout,
      }
    );

    return {
      success: true,
      topic,
      agents: agentConfigs.map(a => a.name),
      rounds: chatResult.chat_history?.length || 0,
      result: this._formatResult(chatResult),
      conclusion: this._extractConclusion(chatResult),
    };
  }

  /**
   * Extrair conclusão de um debate
   */
  _extractConclusion(chatResult) {
    if (!chatResult || !chatResult.chat_history) return null;

    const lastMessage = chatResult.chat_history[chatResult.chat_history.length - 1];
    return lastMessage?.content || null;
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // LIMPEZA
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  cleanup() {
    this.agents.clear();
    this.conversations.clear();
    this._initialized = false;
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // GETTERS
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  get name() {
    return 'autogen_adapter';
  }

  get type() {
    return 'adapter';
  }

  get framework() {
    return 'autogen';
  }

  get isInitialized() {
    return this._initialized;
  }

  get agentCount() {
    return this.agents.size;
  }
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// EXPORT
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

export default AutoGenAdapter;

// Exportar instância padrão
export const autogenAdapter = new AutoGenAdapter();
