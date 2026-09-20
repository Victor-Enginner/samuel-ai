/**
 * CrewAI Adapter — Adapter para CrewAI
 * 
 * Permite usar agentes e crews do CrewAI como parte do sistema multi-agentes do Samuel AI.
 * 
 * Requisitos:
 *   - crewai instalado (npm install crewai)
 *   - Chave de API OpenAI ou outro provider compatível
 */

import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// CONFIGURAÇÃO PADRÃO
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const DEFAULT_CONFIG = {
  // Configuração do LLM para CrewAI
  llm: {
    provider: 'openai',
    api_key: process.env.OPENAI_API_KEY || process.env.LLM_API_KEY,
    model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
    temperature: 0.7,
  },
  // Timeout para execução
  timeout: 120000,
  // Configuração de verbose
  verbose: process.env.NODE_ENV === 'development' ? 2 : 0,
};

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// CLASSE DO ADAPTER
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

class CrewAIAdapter {
  constructor(config = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.crewai = null;
    this.agents = new Map(); // Cache de agentes CrewAI
    this.crews = new Map(); // Cache de crews
    this.tasks = new Map(); // Cache de tasks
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
        // Tentar carregar CrewAI
        let crewai;
        try {
          crewai = await import('crewai');
        } catch (err) {
          // Tentar instalar se não existir
          console.warn('[CrewAI] crewai não encontrado. Tentando instalar...');
          const { execSync } = await import('child_process');
          execSync('npm install crewai', {
            stdio: 'inherit',
            shell: true,
            cwd: __dirname,
          });
          crewai = await import('crewai');
        }

        this.crewai = crewai;
        this._initialized = true;
        console.log('[CrewAI] Adapter inicializado com sucesso');
      } catch (err) {
        console.error('[CrewAI] Erro na inicialização:', err.message);
        throw new Error(`Failed to initialize CrewAI adapter: ${err.message}`);
      }
    })();

    return this._initPromise;
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // CRIAÇÃO DE AGENTES
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  /**
   * Criar um agente CrewAI
   * 
   * @param {Object} options - Opções do agente
   * @param {string} options.name - Nome do agente
   * @param {string} options.role - Papel do agente
   * @param {string} options.goal - Objetivo do agente
   * @param {string} options.backstory - Histórico do agente
   * @param {boolean} options.allow_delegation - Permitir delegação
   * @param {number} options.verbose - Nível de verbose
   * @returns {Promise<Object>} - Agente CrewAI
   */
  async createAgent(options = {}) {
    await this._initialize();

    const {
      name = 'agent',
      role = 'general',
      goal = 'Help the user with their requests',
      backstory = '',
      allow_delegation = true,
      verbose = this.config.verbose,
      ...rest
    } = options;

    const agent = new this.crewai.Agent({
      role,
      goal,
      backstory,
      name,
      allow_delegation,
      verbose,
      llm: this.config.llm,
      ...rest,
    });

    this.agents.set(name, agent);
    return agent;
  }

  /**
   * Criar um agente pesquisador
   */
  async createResearcher(options = {}) {
    return this.createAgent({
      name: options.name || 'researcher',
      role: 'Researcher',
      goal: 'Find accurate and up-to-date information',
      backstory: `You are a research expert with access to vast amounts of information. ${options.backstory || ''}`,
      ...options,
    });
  }

  /**
   * Criar um agente roteirista
   */
  async createWriter(options = {}) {
    return this.createAgent({
      name: options.name || 'writer',
      role: 'Content Writer',
      goal: 'Create engaging and high-quality content',
      backstory: `You are a creative writer with experience in various formats. ${options.backstory || ''}`,
      ...options,
    });
  }

  /**
   * Criar um agente analista de código
   */
  async createCodeReviewer(options = {}) {
    return this.createAgent({
      name: options.name || 'code_reviewer',
      role: 'Code Reviewer',
      goal: 'Analyze code for bugs, security issues, and performance',
      backstory: `You are a senior developer with expertise in code review. ${options.backstory || ''}`,
      ...options,
    });
  }

  /**
   * Criar um agente de planejamento
   */
  async createPlanner(options = {}) {
    return this.createAgent({
      name: options.name || 'planner',
      role: 'Project Planner',
      goal: 'Break down complex projects into manageable tasks',
      backstory: `You are an experienced project manager. ${options.backstory || ''}`,
      ...options,
    });
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // CRIAÇÃO DE TASKS
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  /**
   * Criar uma task CrewAI
   * 
   * @param {Object} options - Opções da task
   * @param {string} options.description - Descrição da task
   * @param {Object|string} options.agent - Agente ou nome do agente
   * @param {Array<Object>} options.expected_output - Saída esperada
   * @param {Object} options.tools - Ferramentas disponíveis
   * @param {boolean} options.async_execution - Execução assíncrona
   * @param {Function} options.callback - Callback para execução assíncrona
   * @returns {Promise<Object>} - Task CrewAI
   */
  async createTask(options = {}) {
    await this._initialize();

    const {
      description,
      agent: agentParam,
      expected_output = null,
      tools = [],
      async_execution = false,
      callback = null,
      ...rest
    } = options;

    if (!description) throw new Error('Task description is required');

    // Resolver agente
    let agent;
    if (typeof agentParam === 'string') {
      agent = this.agents.get(agentParam);
      if (!agent) {
        throw new Error(`Agent ${agentParam} not found`);
      }
    } else if (agentParam) {
      agent = agentParam;
    } else {
      // Usar agente padrão
      agent = await this.createAgent({
        name: `task_agent_${Date.now()}`,
        role: 'Task Executor',
        goal: 'Execute tasks efficiently',
      });
    }

    const task = new this.crewai.Task({
      description,
      agent,
      expected_output,
      tools,
      async_execution,
      callback,
      ...rest,
    });

    this.tasks.set(task.id, task);
    return task;
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // CRIAÇÃO DE CREWS (GRUPOS MULTI-AGENTES)
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  /**
   * Criar um crew (grupo de agentes)
   * 
   * @param {Object} options - Opções do crew
   * @param {Array<Object>} options.agents - Lista de agentes
   * @param {Array<Object>} options.tasks - Lista de tasks
   * @param {number} options.max_rpm - Máximo de requests por minuto
   * @param {string} options.share_crew - Compartilhar crew entre execuções
   * @param {number} options.verbose - Nível de verbose
   * @returns {Promise<Object>} - Crew CrewAI
   */
  async createCrew(options = {}) {
    await this._initialize();

    const {
      agents: agentConfigs = [],
      tasks: taskConfigs = [],
      max_rpm = 100,
      share_crew = false,
      verbose = this.config.verbose,
      ...rest
    } = options;

    // Criar agentes
    const agents = [];
    for (const config of agentConfigs) {
      const agent = await this.createAgent(config);
      agents.push(agent);
    }

    // Criar tasks
    const tasks = [];
    for (const config of taskConfigs) {
      const task = await this.createTask({
        ...config,
        agent: config.agent || agents[0],
      });
      tasks.push(task);
    }

    // Criar crew
    const crew = new this.crewai.Crew({
      agents,
      tasks,
      max_rpm,
      share_crew,
      verbose,
      llm: this.config.llm,
      ...rest,
    });

    this.crews.set(crew.id, crew);
    return crew;
  }

  /**
   * Criar um crew rápido com um único agente e task
   * 
   * @param {Object} options - Opções
   * @param {string} options.task - Descrição da task
   * @param {Object} options.agent - Configuração do agente
   * @returns {Promise<Object>} - Crew pronto para execução
   */
  async createQuickCrew(options = {}) {
    await this._initialize();

    const {
      task: taskDescription,
      agent: agentConfig = {},
      ...crewOptions
    } = options;

    if (!taskDescription) throw new Error('Task description is required');

    // Criar agente
    const agent = await this.createAgent({
      name: agentConfig.name || 'quick_agent',
      role: agentConfig.role || 'Task Executor',
      goal: agentConfig.goal || 'Execute the given task',
      ...agentConfig,
    });

    // Criar crew
    const crew = new this.crewai.Crew({
      agents: [agent],
      tasks: [
        new this.crewai.Task({
          description: taskDescription,
          agent,
          expected_output: agentConfig.expected_output || 'The task is completed successfully',
        }),
      ],
      max_rpm: 100,
      verbose: this.config.verbose,
      llm: this.config.llm,
      ...crewOptions,
    });

    this.crews.set(crew.id, crew);
    return crew;
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // EXECUÇÃO DE TAREFAS
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  /**
   * Executar uma crew
   * 
   * @param {Object} options - Opções de execução
   * @param {string|Object} options.crew - Crew ou ID da crew
   * @param {Function} options.onUpdate - Callback para updates
   * @returns {Promise<Object>} - Resultado da execução
   */
  async executeCrew(options = {}) {
    await this._initialize();

    const {
      crew: crewParam,
      onUpdate = null,
      timeout = this.config.timeout,
    } = options;

    let crew;
    if (typeof crewParam === 'string') {
      crew = this.crews.get(crewParam);
      if (!crew) {
        throw new Error(`Crew ${crewParam} not found`);
      }
    } else if (crewParam) {
      crew = crewParam;
    } else {
      throw new Error('Crew is required');
    }

    // Configurar callback se fornecido
    if (onUpdate) {
      crew.on('task_started', (task) => {
        onUpdate({ type: 'task_started', task: task.description });
      });
      
      crew.on('task_completed', (task, result) => {
        onUpdate({ type: 'task_completed', task: task.description, result });
      });
      
      crew.on('crew_completed', (result) => {
        onUpdate({ type: 'crew_completed', result });
      });
    }

    // Executar crew
    const controller = new this.crewai.CrewController(crew);
    
    try {
      const result = await controller.execute({
        timeout,
      });

      return {
        success: true,
        result,
        crewId: crew.id,
        tasksCompleted: crew.tasks.length,
        summary: result?.final_output || 'Crew execution completed',
      };
    } catch (err) {
      return {
        success: false,
        error: err.message,
        crewId: crew.id,
      };
    }
  }

  /**
   * Executar uma task individualmente
   * 
   * @param {Object} options - Opções de execução
   * @param {string|Object} options.task - Task ou ID da task
   * @returns {Promise<Object>} - Resultado da execução
   */
  async executeTask(options = {}) {
    await this._initialize();

    const {
      task: taskParam,
      timeout = this.config.timeout,
    } = options;

    let task;
    if (typeof taskParam === 'string') {
      task = this.tasks.get(taskParam);
      if (!task) {
        throw new Error(`Task ${taskParam} not found`);
      }
    } else if (taskParam) {
      task = taskParam;
    } else {
      throw new Error('Task is required');
    }

    // Executar task
    try {
      const result = await task.execute({
        timeout,
      });

      return {
        success: true,
        result,
        taskId: task.id,
        summary: result?.final_output || 'Task completed',
      };
    } catch (err) {
      return {
        success: false,
        error: err.message,
        taskId: task.id,
      };
    }
  }

  /**
   * Executar um agente direto (sem crew)
   * 
   * @param {Object} options - Opções de execução
   * @param {string} options.task - Tarefa a executar
   * @param {string} options.agentId - ID do agente
   * @returns {Promise<Object>} - Resultado da execução
   */
  async execute(options = {}) {
    await this._initialize();

    const {
      task,
      agentId = 'agent',
      timeout = this.config.timeout,
    } = options;

    if (!task) throw new Error('Task is required');

    let agent = this.agents.get(agentId);
    if (!agent) {
      // Criar agente padrão
      agent = await this.createAgent({
        name: agentId,
        role: 'Task Executor',
        goal: 'Execute tasks efficiently',
      });
    }

    // Criar task e crew rápidos
    const crew = await this.createQuickCrew({
      task,
      agent: { name: agentId },
    });

    // Executar
    return this.executeCrew({ crew, timeout });
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // DEBATE MULTI-AGENTE
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  /**
   * Realizar um debate entre múltiplos agentes usando CrewAI
   * 
   * @param {Object} options - Opções do debate
   * @param {string} options.topic - Tópico do debate
   * @param {Array<Object>} options.agents - Configurações dos agentes
   * @param {number} options.rounds - Número de rodadas (iterações)
   * @returns {Promise<Object>} - Resultado do debate
   */
  async debate(options = {}) {
    await this._initialize();

    const {
      topic,
      agents: agentConfigs = [],
      rounds = 3,
      timeout = this.config.timeout,
    } = options;

    if (!topic) throw new Error('Topic is required');
    if (agentConfigs.length < 2) {
      throw new Error('At least 2 agents are required for a debate');
    }

    // Criar agentes com perspectivas diferentes
    const agents = [];
    const perspectives = [
      'Optimistic and supportive',
      'Skeptical and analytical',
      'Practical and solution-oriented',
      'Creative and innovative',
    ];

    for (let i = 0; i < agentConfigs.length; i++) {
      const config = agentConfigs[i];
      const perspective = perspectives[i % perspectives.length];
      
      const agent = await this.createAgent({
        name: config.name || `debater_${i + 1}`,
        role: config.role || 'Debater',
        goal: `Engage in a productive debate about "${topic}" from a ${perspective.toLowerCase()} perspective`,
        backstory: `${config.backstory || ''} Your perspective is: ${perspective}.`,
      });
      
      agents.push(agent);
    }

    // Criar tasks para cada agente expressar sua perspectiva
    const tasks = agents.map((agent, index) => (
      new this.crewai.Task({
        description: `Provide your perspective on the topic: "${topic}". Consider different viewpoints and present well-reasoned arguments. Agent ${index + 1} perspective.`,
        agent,
        expected_output: `A well-structured argument or perspective on "${topic}" from ${agent.role || 'a debater'}'s point of view.`,
      })
    ));

    // Adicionar task de conclusão
    const conclutor = await this.createAgent({
      name: 'conclutor',
      role: 'Debate Conclutor',
      goal: 'Synthesize the debate into a balanced conclusion',
      backstory: 'You are an impartial moderator who synthesizes different perspectives into a balanced conclusion.',
    });
    
    agents.push(conclutor);
    tasks.push(
      new this.crewai.Task({
        description: `Synthesize all the perspectives provided by the other agents into a balanced, well-reasoned conclusion about "${topic}".`,
        agent: conclutor,
        expected_output: `A comprehensive conclusion that considers all perspectives and provides a final, balanced viewpoint on "${topic}".`,
      })
    );

    // Criar crew para o debate
    const crew = new this.crewai.Crew({
      agents,
      tasks,
      max_rpm: 100,
      verbose: this.config.verbose,
      llm: this.config.llm,
      process: 'sequential', // Executar tasks sequencialmente para simular debate
    });

    // Executar debate
    const controller = new this.crewai.CrewController(crew);
    const result = await controller.execute({
      timeout: timeout * rounds,
    });

    return {
      success: true,
      topic,
      agents: agentConfigs.map((a, i) => a.name || `debater_${i + 1}`),
      rounds,
      result: this._formatResult(result),
      conclusion: result?.final_output,
    };
  }

  /**
   * Formatar resultado do CrewAI
   */
  _formatResult(result) {
    if (!result) return {};

    const formatted = {
      raw: result,
      finalOutput: result.final_output || null,
      tasks: result.tasks || [],
      agents: result.agents || [],
      cost: result.cost || 0,
      tokenUsage: result.token_usage || {},
    };

    return formatted;
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // FERRAMENTAS AVANÇADAS
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  /**
   * Criar um workflow de múltiplas etapas
   * 
   * @param {Object} options - Opções do workflow
   * @param {Array<Object>} options.steps - Etapas do workflow
   * @returns {Promise<Object>} - Resultado do workflow
   */
  async executeWorkflow(options = {}) {
    await this._initialize();

    const {
      steps = [],
      timeout = this.config.timeout,
    } = options;

    if (!steps.length) throw new Error('At least one step is required');

    const agents = [];
    const tasks = [];

    // Criar agentes e tasks para cada etapa
    for (let i = 0; i < steps.length; i++) {
      const step = steps[i];
      const agent = await this.createAgent({
        name: step.agentName || `step_${i + 1}_agent`,
        role: step.role || 'Step Executor',
        goal: step.goal || `Execute step ${i + 1}: ${step.description}`,
        backstory: step.backstory || '',
      });
      
      agents.push(agent);
      
      const task = new this.crewai.Task({
        description: step.description,
        agent,
        expected_output: step.expectedOutput || `Step ${i + 1} completed successfully`,
      });
      
      tasks.push(task);
    }

    // Criar crew
    const crew = new this.crewai.Crew({
      agents,
      tasks,
      max_rpm: 100,
      verbose: this.config.verbose,
      llm: this.config.llm,
    });

    // Executar workflow
    const controller = new this.crewai.CrewController(crew);
    const result = await controller.execute({
      timeout,
    });

    return {
      success: true,
      workflow: steps.map(s => s.description),
      result: this._formatResult(result),
      stepsCompleted: steps.length,
      summary: result?.final_output || 'Workflow completed',
    };
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // LIMPEZA
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  cleanup() {
    this.agents.clear();
    this.crews.clear();
    this.tasks.clear();
    this._initialized = false;
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // GETTERS
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  get name() {
    return 'crewai_adapter';
  }

  get type() {
    return 'adapter';
  }

  get framework() {
    return 'crewai';
  }

  get isInitialized() {
    return this._initialized;
  }

  get agentCount() {
    return this.agents.size;
  }

  get crewCount() {
    return this.crews.size;
  }

  get taskCount() {
    return this.tasks.size;
  }
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// EXPORT
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

export default CrewAIAdapter;

// Exportar instância padrão
export const crewaiAdapter = new CrewAIAdapter();
