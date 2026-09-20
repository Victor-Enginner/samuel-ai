/**
 * LangGraph Adapter — Adapter para LangGraph
 * 
 * Permite usar graph de agentes LangGraph como parte do sistema multi-agentes do Samuel AI.
 * 
 * Requisitos:
 *   - @langchain/langgraph instalado (npm install @langchain/langgraph)
 *   - Chave de API LLM compatível
 */

import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// CONFIGURAÇÃO PADRÃO
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const DEFAULT_CONFIG = {
  // Configuração do LLM
  llm: {
    provider: 'openai',
    apiKey: process.env.OPENAI_API_KEY || process.env.LLM_API_KEY,
    model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
    temperature: 0.7,
  },
  // Timeout para execução
  timeout: 120000,
  // Debug mode
  debug: process.env.NODE_ENV === 'development',
};

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// CLASSE DO ADAPTER
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

class LangGraphAdapter {
  constructor(config = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.langchain = null;
    this.langgraph = null;
    this.graphs = new Map(); // Cache de graphs
    this.nodes = new Map(); // Cache de nodes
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
        // Tentar carregar LangChain e LangGraph
        let langchain, langgraph;
        
        try {
          langchain = await import('@langchain/core');
          langgraph = await import('@langchain/langgraph');
        } catch (err) {
          // Tentar instalar
          console.warn('[LangGraph] @langchain/langgraph não encontrado. Tentando instalar...');
          const { execSync } = await import('child_process');
          execSync('npm install @langchain/core @langchain/langgraph langchain', {
            stdio: 'inherit',
            shell: true,
            cwd: __dirname,
          });
          langchain = await import('@langchain/core');
          langgraph = await import('@langchain/langgraph');
        }

        this.langchain = langchain;
        this.langgraph = langgraph;
        this._initialized = true;
        console.log('[LangGraph] Adapter inicializado com sucesso');
      } catch (err) {
        console.error('[LangGraph] Erro na inicialização:', err.message);
        throw new Error(`Failed to initialize LangGraph adapter: ${err.message}`);
      }
    })();

    return this._initPromise;
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // CRIAÇÃO DE NODES (AGENTES)
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  /**
   * Criar um node (agente) para o graph
   * 
   * @param {Object} options - Opções do node
   * @param {string} options.name - Nome do node
   * @param {Function|Object} options.action - Ação do node (função ou LLM)
   * @param {string} options.description - Descrição do node
   * @returns {Object} - Node do LangGraph
   */
  async createNode(options = {}) {
    await this._initialize();

    const {
      name,
      action,
      description = '',
      ...rest
    } = options;

    if (!name) throw new Error('Node name is required');
    if (!action) throw new Error('Node action is required');

    // Se action for uma string (nome de um LLM), criar o node com LLM
    if (typeof action === 'string') {
      const node = this._createLLMNode(name, action, description);
      this.nodes.set(name, node);
      return node;
    }

    // Se action for uma função, criar node customizado
    if (typeof action === 'function') {
      const node = this._createFunctionNode(name, action, description);
      this.nodes.set(name, node);
      return node;
    }

    // Se action for um objeto (configuração customizada)
    const node = action;
    this.nodes.set(name, node);
    return node;
  }

  /**
   * Criar um node com LLM
   */
  _createLLMNode(name, llmName, description) {
    const llm = this._getLLM(llmName);
    
    return {
      name,
      description,
      action: (input, config) => {
        return llm.invoke(input, config);
      },
    };
  }

  /**
   * Criar um node com função customizada
   */
  _createFunctionNode(name, func, description) {
    return {
      name,
      description,
      action: (input, config) => {
        return func(input, config);
      },
    };
  }

  /**
   * Obter LLM configurado
   */
  _getLLM(llmName) {
    const { ChatOpenAI, ChatGroq, ChatMistralAI, ChatGoogleGenerativeAI } = this.langchain;
    
    const llmMap = {
      'openai': new ChatOpenAI({
        ...this.config.llm,
        model: llmName || this.config.llm.model,
      }),
      'groq': new ChatGroq({
        ...this.config.llm,
        model: llmName || this.config.llm.model,
      }),
      'mistral': new ChatMistralAI({
        ...this.config.llm,
        model: llmName || this.config.llm.model,
      }),
      'gemini': new ChatGoogleGenerativeAI({
        ...this.config.llm,
        model: llmName || this.config.llm.model,
      }),
    };

    return llmMap[llmName.toLowerCase()] || llmMap[this.config.llm.provider || 'openai'];
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // CRIAÇÃO DE GRAPHS
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  /**
   * Criar um graph sequencial simples
   * 
   * @param {Object} options - Opções do graph
   * @param {Array<Object>} options.nodes - Lista de nodes
   * @param {string} options.start - Node de início
   * @param {string} options.end - Node de fim (opcional)
   * @returns {Promise<Object>} - Graph LangGraph
   */
  async createSequentialGraph(options = {}) {
    await this._initialize();

    const {
      nodes: nodeConfigs = [],
      start = null,
      end = null,
      ...rest
    } = options;

    if (!nodeConfigs.length) throw new Error('At least one node is required');

    // Criar nodes
    const nodeMap = {};
    for (const config of nodeConfigs) {
      const node = await this.createNode(config);
      nodeMap[node.name] = node.action;
    }

    // Criar edges (sequencial: A -> B -> C ...)
    const edges = [];
    const nodeNames = nodeConfigs.map(n => n.name);
    
    for (let i = 0; i < nodeNames.length - 1; i++) {
      edges.push({
        from: nodeNames[i],
        to: nodeNames[i + 1],
      });
    }

    // Criar graph
    const graph = new this.langgraph.StateGraph({
      nodes: nodeMap,
      edges,
    });

    // Definir start e end
    const graphName = `seq_${Date.now()}`;
    this.graphs.set(graphName, { graph, start: start || nodeNames[0], end });

    return {
      id: graphName,
      graph,
      start: start || nodeNames[0],
      end,
    };
  }

  /**
   * Criar um graph condicional
   * 
   * @param {Object} options - Opções do graph
   * @param {Object} options.nodes - Mapa de nodes {name: config}
   * @param {Object} options.edges - Mapa de edges {from: [to1, to2, ...]}
   * @param {string} options.start - Node de início
   * @param {Function} options.condition - Função para decidir próxima etapa
   * @returns {Promise<Object>} - Graph LangGraph
   */
  async createConditionalGraph(options = {}) {
    await this._initialize();

    const {
      nodes: nodeConfigs = {},
      edges: edgeMap = {},
      start = null,
      condition = null,
      ...rest
    } = options;

    // Criar nodes
    const nodeMap = {};
    for (const [name, config] of Object.entries(nodeConfigs)) {
      const node = await this.createNode({ name, ...config });
      nodeMap[name] = node.action;
    }

    // Criar edges
    const edges = [];
    for (const [from, tos] of Object.entries(edgeMap)) {
      for (const to of (Array.isArray(tos) ? tos : [tos])) {
        edges.push({
          from,
          to,
          // Adicionar condição se fornecida
          ...(condition ? { condition: (state) => condition(state, from, to) } : {}),
        });
      }
    }

    // Criar graph
    const graph = new this.langgraph.StateGraph({
      nodes: nodeMap,
      edges,
    });

    // Se fornecida uma condição global, adicionar como DEFAULT
    if (condition) {
      graph.addDefaultNode('default', (state) => state);
      graph.addEdge('__start__', 'default');
    }

    const graphName = `cond_${Date.now()}`;
    this.graphs.set(graphName, { graph, start: start || '__start__' });

    return {
      id: graphName,
      graph,
      start: start || '__start__',
    };
  }

  /**
   * Criar um graph paralelo
   * 
   * @param {Object} options - Opções do graph
   * @param {Array<Object>} options.parallelNodes - Nodes a serem executados em paralelo
   * @param {string} options.start - Node de início
   * @param {string} options.join - Node de junção
   * @returns {Promise<Object>} - Graph LangGraph
   */
  async createParallelGraph(options = {}) {
    await this._initialize();

    const {
      parallelNodes: nodeConfigs = [],
      start = 'start',
      join = 'join',
      ...rest
    } = options;

    if (!nodeConfigs.length) throw new Error('At least one parallel node is required');

    // Criar nodes
    const nodeMap = {};
    for (const config of nodeConfigs) {
      const node = await this.createNode(config);
      nodeMap[node.name] = node.action;
    }

    // Adicionar start e join nodes
    nodeMap[start] = async (state) => {
      console.log('[LangGraph] Starting parallel execution');
      return { ...state, parallel_start: true };
    };

    nodeMap[join] = async (state) => {
      console.log('[LangGraph] Joining parallel paths');
      return { ...state, parallel_complete: true };
    };

    // Criar edges: start -> todos os nodes paralelos -> join
    const edges = [
      { from: start, to: '__parallel__' },
    ];

    for (const config of nodeConfigs) {
      edges.push({
        from: '__parallel__',
        to: config.name,
      });
      edges.push({
        from: config.name,
        to: join,
      });
    }

    // Criar graph
    const graph = new this.langgraph.StateGraph({
      nodes: nodeMap,
      edges,
    });

    const graphName = `parallel_${Date.now()}`;
    this.graphs.set(graphName, { graph, start });

    return {
      id: graphName,
      graph,
      start,
      join,
    };
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // EXECUÇÃO DE GRAPHS
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  /**
   * Executar um graph
   * 
   * @param {Object} options - Opções de execução
   * @param {string|Object} options.graph - Graph ou ID do graph
   * @param {Object} options.input - Input inicial
   * @param {string} options.start - Node de início
   * @param {number} options.maxSteps - Máximo de passos
   * @returns {Promise<Object>} - Resultado da execução
   */
  async execute(options = {}) {
    await this._initialize();

    const {
      graph: graphParam,
      input = {},
      start = null,
      maxSteps = 100,
      ...rest
    } = options;

    let graphInfo;
    if (typeof graphParam === 'string') {
      graphInfo = this.graphs.get(graphParam);
      if (!graphInfo) {
        throw new Error(`Graph ${graphParam} not found`);
      }
    } else if (graphParam) {
      graphInfo = { graph: graphParam };
    } else {
      throw new Error('Graph is required');
    }

    const { graph } = graphInfo;
    const startNode = start || graphInfo.start;

    // Compilar graph
    const app = graph.compile({
      debug: this.config.debug,
    });

    // Executar
    try {
      const result = await app.invoke(input, {
        ...rest,
        recursionLimit: maxSteps,
      });

      return {
        success: true,
        result,
        graphId: graphParam,
        steps: result?.steps || 0,
        summary: this._formatResult(result),
      };
    } catch (err) {
      return {
        success: false,
        error: err.message,
        graphId: graphParam,
      };
    }
  }

  /**
   * Executar um workflow multi-agente usando LangGraph
   * 
   * @param {Object} options - Opções do workflow
   * @param {string} options.task - Tarefa a executar
   * @param {Array<Object>} options.agents - Configurações dos agentes
   * @param {string} options.strategy - Estratégia: sequential, parallel, conditional
   * @returns {Promise<Object>} - Resultado do workflow
   */
  async executeWorkflow(options = {}) {
    await this._initialize();

    const {
      task,
      agents: agentConfigs = [],
      strategy = 'sequential',
      ...rest
    } = options;

    if (!task) throw new Error('Task is required');
    if (!agentConfigs.length) throw new Error('At least one agent is required');

    // Criar nodes para cada agente
    const nodeConfigs = agentConfigs.map((agent, index) => ({
      name: agent.name || `agent_${index + 1}`,
      action: (state, config) => {
        // Simular called do agente
        return this._simulateAgentCall(agent, state, config);
      },
      description: agent.description || `Agent ${index + 1}`,
    }));

    // Criar graph com base na estratégia
    let graph;
    switch (strategy.toLowerCase()) {
      case 'parallel':
        graph = await this.createParallelGraph({
          parallelNodes: nodeConfigs,
          start: 'start',
          join: 'end',
        });
        break;
      case 'conditional':
        graph = await this.createConditionalGraph({
          nodes: Object.fromEntries(
            nodeConfigs.map(n => [n.name, n])
          ),
          edges: Object.fromEntries(
            nodeConfigs.slice(0, -1).map((n, i) => [
              n.name,
              nodeConfigs[i + 1].name,
            ])
          ),
          start: nodeConfigs[0].name,
        });
        break;
      case 'sequential':
      default:
        graph = await this.createSequentialGraph({
          nodes: nodeConfigs,
        });
        break;
    }

    // Executar graph
    return this.execute({
      graph: graph.id,
      input: { task, agents: agentConfigs },
      ...rest,
    });
  }

  /**
   * Simular chamada de agente
   */
  async _simulateAgentCall(agentConfig, state, config) {
    const { ChatOpenAI } = this.langchain;
    
    const llm = new ChatOpenAI({
      ...this.config.llm,
      model: agentConfig.model || this.config.llm.model,
    });

    const prompt = `
      You are ${agentConfig.name || 'an agent'} with the following role: ${agentConfig.role || 'general assistant'}.
      
      Current task: ${state.task}
      Previous result: ${state.result || 'None'}
      
      Please provide your contribution to complete this task.
    `;

    const response = await llm.invoke([
      ['system', prompt],
      ['human', state.task],
    ]);

    return {
      ...state,
      result: response.content,
      agent: agentConfig.name,
    };
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // WORKFLOWS PRONTOS
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  /**
   * Criar um workflow de pesquisa -> análise -> decisão
   */
  async createResearchWorkflow(options = {}) {
    await this._initialize();

    const {
      task,
      ...rest
    } = options;

    if (!task) throw new Error('Research task is required');

    // Definir agentes
    const agents = [
      {
        name: 'researcher',
        role: 'Researcher',
        description: 'Finds and verifies information',
      },
      {
        name: 'analyst',
        role: 'Analyst',
        description: 'Analyzes information and identifies patterns',
      },
      {
        name: 'decision_maker',
        role: 'Decision Maker',
        description: 'Makes decisions based on research and analysis',
      },
    ];

    // Criar graph sequencial
    const graph = await this.createSequentialGraph({
      nodes: agents.map(agent => ({
        name: agent.name,
        action: (state) => this._simulateAgentCall(agent, state, {}),
        description: agent.description,
      })),
    });

    // Executar
    return this.execute({
      graph: graph.id,
      input: { task, type: 'research' },
      ...rest,
    });
  }

  /**
   * Criar um workflow de brainstorming paralelo
   */
  async createBrainstormingWorkflow(options = {}) {
    await this._initialize();

    const {
      topic,
      numAgents = 3,
      ...rest
    } = options;

    if (!topic) throw new Error('Brainstorming topic is required');

    // Criar agentes com diferentes perspectivas
    const agents = [];
    for (let i = 0; i < numAgents; i++) {
      agents.push({
        name: `brainstormer_${i + 1}`,
        role: `Brainstormer ${i + 1}`,
        description: `Generates ideas from perspective ${i + 1}`,
      });
    }

    // Criar graph paralelo
    const graph = await this.createParallelGraph({
      parallelNodes: agents.map(agent => ({
        name: agent.name,
        action: (state) => this._simulateBrainstorming(agent, state, {}),
        description: agent.description,
      })),
      start: 'start',
      join: 'collector',
    });

    // Adicionar node coletor
    const graphInfo = this.graphs.get(graph.id);
    graphInfo.graph.nodes.collector = async (state) => {
      const ideas = [];
      for (let i = 0; i < numAgents; i++) {
        if (state[`brainstormer_${i + 1}`]) {
          ideas.push(state[`brainstormer_${i + 1}`]);
        }
      }
      return {
        ...state,
        all_ideas: ideas,
        count: ideas.length,
      };
    };

    graphInfo.graph.addEdge('start', 'collector');
    for (let i = 0; i < numAgents; i++) {
      graphInfo.graph.addEdge(`brainstormer_${i + 1}`, 'collector');
    }

    // Executar
    return this.execute({
      graph: graph.id,
      input: { topic, type: 'brainstorming' },
      ...rest,
    });
  }

  /**
   * Simular brainstorming
   */
  async _simulateBrainstorming(agentConfig, state, config) {
    const { ChatOpenAI } = this.langchain;
    
    const llm = new ChatOpenAI({
      ...this.config.llm,
      model: agentConfig.model || this.config.llm.model,
      temperature: 0.9, // Mais criativo para brainstorming
    });

    const prompt = `
      You are ${agentConfig.name} with perspective ${agentConfig.role}.
      Generate creative ideas about: "${state.topic}"
      
      Guidelines:
      - Generate at least 5 distinct ideas
      - Be creative and think outside the box
      - Each idea should be unique and valuable
      - Format: One idea per line, prefixed with "- "
    `;

    const response = await llm.invoke([
      ['system', prompt],
      ['human', `Generate ideas for: ${state.topic}`],
    ]);

    return {
      ...state,
      [agentConfig.name]: response.content,
    };
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // DEBATE MULTI-AGENTE
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  /**
   * Realizar um debate entre múltiplos agentes usando LangGraph
   * 
   * @param {Object} options - Opções do debate
   * @param {string} options.topic - Tópico do debate
   * @param {Array<Object>} options.agents - Configurações dos agentes
   * @param {number} options.rounds - Número de rodadas
   * @returns {Promise<Object>} - Resultado do debate
   */
  async debate(options = {}) {
    await this._initialize();

    const {
      topic,
      agents: agentConfigs = [],
      rounds = 3,
      ...rest
    } = options;

    if (!topic) throw new Error('Debate topic is required');
    if (agentConfigs.length < 2) {
      throw new Error('At least 2 agents are required for a debate');
    }

    // Criar graph de debate
    const graph = await this.createConditionalGraph({
      nodes: Object.fromEntries(
        agentConfigs.map((agent, index) => [
          agent.name || `debater_${index + 1}`,
          {
            action: (state) => this._simulateDebateTurn(agent, state, index),
            description: `Debater ${index + 1}`,
          },
        ])
      ),
      edges: Object.fromEntries(
        agentConfigs.slice(0, -1).map((agent, i) => [
          agent.name || `debater_${i + 1}`,
          agentConfigs[i + 1].name || `debater_${i + 2}`,
        ])
      ),
      start: agentConfigs[0].name || 'debater_1',
      condition: (state, from, to) => {
        // Continuar se não atingiu o número de rounds
        return (state.rounds || 0) < rounds;
      },
    });

    // Executar debate
    return this.execute({
      graph: graph.id,
      input: {
        topic,
        agents: agentConfigs,
        rounds: 0,
        history: [],
      },
      maxSteps: rounds * agentConfigs.length * 2,
      ...rest,
    });
  }

  /**
   * Simular turno de debate
   */
  async _simulateDebateTurn(agentConfig, state, index) {
    const { ChatOpenAI } = this.langchain;
    
    const llm = new ChatOpenAI({
      ...this.config.llm,
      model: agentConfig.model || this.config.llm.model,
    });

    const history = state.history || [];
    const previousMessages = history.map(h => `\n${h.agent}: ${h.message}`).join('');

    const prompt = `
      You are ${agentConfig.name || `Debater ${index + 1}`} participating in a debate.
      Topic: "${state.topic}"
      
      Previous discussion:${previousMessages || ' (none yet)'}
      
      Your role: ${agentConfig.role || 'Present your perspective on the topic'}
      
      Guidelines:
      - Present a clear argument or counter-argument
      - Respond to previous points if applicable
      - Be respectful and constructive
      - Keep your response concise but substantial
    `;

    const response = await llm.invoke([
      ['system', prompt],
      ['human', `Please provide your contribution to the debate on: "${state.topic}"`],
    ]);

    return {
      ...state,
      rounds: (state.rounds || 0) + 1,
      history: [
        ...history,
        {
          agent: agentConfig.name || `debater_${index + 1}`,
          message: response.content,
        },
      ],
    };
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // FORMATAÇÃO DE RESULTADOS
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  _formatResult(result) {
    if (!result) return {};

    const formatted = {
      raw: result,
      output: null,
      steps: [],
    };

    // Extrair dados do resultado
    if (result.output) {
      formatted.output = result.output;
    }

    if (result.steps) {
      formatted.steps = result.steps;
    }

    if (result.history) {
      formatted.history = result.history;
    }

    return formatted;
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // LIMPEZA
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  cleanup() {
    this.graphs.clear();
    this.nodes.clear();
    this._initialized = false;
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // GETTERS
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  get name() {
    return 'langgraph_adapter';
  }

  get type() {
    return 'adapter';
  }

  get framework() {
    return 'langgraph';
  }

  get isInitialized() {
    return this._initialized;
  }

  get graphCount() {
    return this.graphs.size;
  }

  get nodeCount() {
    return this.nodes.size;
  }
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// EXPORT
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

export default LangGraphAdapter;

// Exportar instância padrão
export const langgraphAdapter = new LangGraphAdapter();
