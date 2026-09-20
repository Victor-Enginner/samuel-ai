/**
 * Agents Module — Módulo principal de gerenciamento de agentes
 * 
 * Este módulo centraliza:
 *   - Registro e carregamento de agentes (internos e externos)
 *   - Orquestração multi-agentes
 *   - Integração com frameworks (AutoGen, CrewAI, LangGraph)
 *   - Gerenciamento de sandbox
 *   - Importação de agentes externos
 */

import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = join(__dirname, '..');

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// IMPORTS PRINCIPAIS
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

// Registry de agentes
import { registry } from './registry.js';

// External Loader
import externalLoader from './external/externalLoader.js';

// Sandbox Manager
import sandboxManager, { SANDBOX_CONFIG } from './external/sandbox/sandboxManager.js';

// Adapters
import AutoGenAdapter, { autogenAdapter } from './external/adapters/autogen_adapter.js';
import CrewAIAdapter, { crewaiAdapter } from './external/adapters/crewai_adapter.js';
import LangGraphAdapter, { langgraphAdapter } from './external/adapters/langgraph_adapter.js';

// Re-exportar named exports para compatibilidade
export { registry };
export { externalLoader };
export { sandboxManager, SANDBOX_CONFIG };
export { AutoGenAdapter, autogenAdapter };
export { CrewAIAdapter, crewaiAdapter };
export { LangGraphAdapter, langgraphAdapter };

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// AGENT ORCHESTRATOR
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

class AgentOrchestrator {
  constructor() {
    this.adapters = {
      autogen: null,
      crewai: null,
      langgraph: null,
    };
    this._initialized = false;
  }

  async _initialize() {
    if (this._initialized) return;
    try {
      this._initialized = true;
      console.log('[AgentOrchestrator] Inicializado - Adapters disponíveis: autogen, crewai, langgraph');
    } catch (err) {
      console.error('[AgentOrchestrator] Erro na inicialização:', err.message);
      throw err;
    }
  }

  async getAdapter(adapterName) {
    await this._initialize();
    const name = adapterName.toLowerCase();
    
    if (!this.adapters[name]) {
      try {
        switch (name) {
          case 'autogen':
            const { autogenAdapter } = await import('./external/adapters/autogen_adapter.js');
            this.adapters[name] = autogenAdapter;
            break;
          case 'crewai':
            const { crewaiAdapter } = await import('./external/adapters/crewai_adapter.js');
            this.adapters[name] = crewaiAdapter;
            break;
          case 'langgraph':
            const { langgraphAdapter } = await import('./external/adapters/langgraph_adapter.js');
            this.adapters[name] = langgraphAdapter;
            break;
          default:
            throw new Error(`Adapter not found: ${adapterName}. Available: autogen, crewai, langgraph`);
        }
      } catch (err) {
        console.error(`[AgentOrchestrator] Error loading adapter ${adapterName}:`, err.message);
        throw err;
      }
    }
    return this.adapters[name];
  }

  async executeWithFramework(options = {}) {
    await this._initialize();
    const { framework, task, config = {}, agents = [], ...rest } = options;
    if (!framework) throw new Error('Framework is required');
    if (!task) throw new Error('Task is required');
    const adapter = await this.getAdapter(framework);
    if (typeof adapter.execute !== 'function') {
      throw new Error(`Adapter ${framework} does not have execute method`);
    }
    return adapter.execute({ task, agents, ...config, ...rest });
  }

  async debateWithFramework(options = {}) {
    await this._initialize();
    const { framework, topic, agents: agentConfigs = [], rounds = 3, config = {}, ...rest } = options;
    if (!framework) throw new Error('Framework is required');
    if (!topic) throw new Error('Topic is required');
    if (agentConfigs.length < 2) throw new Error('At least 2 agents are required for debate');
    const adapter = await this.getAdapter(framework);
    if (typeof adapter.debate !== 'function') {
      throw new Error(`Adapter ${framework} does not have debate method`);
    }
    return adapter.debate({ topic, agents: agentConfigs, rounds, ...config, ...rest });
  }

  async executeWorkflow(options = {}) {
    await this._initialize();
    const { framework = 'crewai', task, agents: agentConfigs = [], strategy = 'sequential', ...rest } = options;
    if (!task) throw new Error('Task is required');
    const adapter = await this.getAdapter(framework);
    if (typeof adapter.executeWorkflow !== 'function') {
      throw new Error(`Adapter ${framework} does not have executeWorkflow method`);
    }
    return adapter.executeWorkflow({ task, agents: agentConfigs, strategy, ...rest });
  }

  async executeWithConsensus(options = {}) {
    await this._initialize();
    const { task, frameworks = ['autogen', 'crewai', 'langgraph'], votesNeeded = 2, config = {} } = options;
    if (!task) throw new Error('Task is required');
    const results = [];
    const errors = [];
    const promises = frameworks.map(async (frameworkName) => {
      try {
        const adapter = await this.getAdapter(frameworkName);
        const result = await adapter.execute({ task, ...config });
        results.push({ framework: frameworkName, result });
      } catch (err) {
        errors.push({ framework: frameworkName, error: err.message });
      }
    });
    await Promise.all(promises);
    if (results.length < votesNeeded) {
      return { success: false, error: 'Consensus not achieved', results, errors, votes: results.length, needed: votesNeeded };
    }
    const normalizedResults = results.map(r => ({ framework: r.framework, normalized: this._normalizeResult(r.result), raw: r.result }));
    const voteCount = new Map();
    normalizedResults.forEach(r => voteCount.set(r.normalized, (voteCount.get(r.normalized) || 0) + 1));
    let winner = null, maxVotes = 0;
    for (const [result, votes] of voteCount) {
      if (votes > maxVotes) { maxVotes = votes; winner = result; }
    }
    return { success: true, task, frameworks, results: normalizedResults, consensus: { winner, votes: maxVotes, total: results.length, achieved: maxVotes >= votesNeeded }, errors };
  }

  _normalizeResult(result) {
    if (!result) return '';
    const content = result.content || result.finalOutput || result.output || result.summary || result.lastMessage?.content || '';
    return String(content).toLowerCase().trim().replace(/\s+/g, ' ');
  }

  async executeRegisteredAgent(options = {}) {
    const { registry } = await import('./registry.js');
    const { agentId, task, ...rest } = options;
    if (!agentId) throw new Error('agentId is required');
    if (!task) throw new Error('Task is required');
    const agent = registry.get(agentId);
    if (!agent) throw new Error(`Agent ${agentId} not registered`);
    return registry.execute(agentId, task, rest);
  }

  async executeAgentWorkflow(options = {}) {
    const { registry } = await import('./registry.js');
    const { agents: agentIds = [], task, parallel = false, ...rest } = options;
    if (!agentIds.length) throw new Error('At least one agent is required');
    if (!task) throw new Error('Task is required');
    if (parallel) {
      const promises = agentIds.map(agentId => registry.execute(agentId, task, rest));
      const results = await Promise.all(promises);
      return { success: true, task, agents: agentIds, parallel: true, results, summary: `Executado ${results.length} agentes em paralelo` };
    } else {
      const results = [];
      let currentInput = { task, ...rest };
      for (const agentId of agentIds) {
        const agent = registry.get(agentId);
        if (!agent) throw new Error(`Agent ${agentId} not registered`);
        const result = await registry.execute(agentId, currentInput);
        results.push({ agentId, result });
        currentInput = { ...currentInput, previousResult: result, previousAgent: agentId };
      }
      return { success: true, task, agents: agentIds, parallel: false, results, summary: `Executado ${results.length} agentes em sequência` };
    }
  }

  get name() { return 'agent_orchestrator'; }
  get isInitialized() { return this._initialized; }
  getAvailableFrameworks() { return ['autogen', 'crewai', 'langgraph']; }
  async getAdaptersStatus() {
    await this._initialize();
    const status = {};
    for (const [name, adapter] of Object.entries(this.adapters)) {
      status[name] = { loaded: adapter !== null, initialized: adapter?.isInitialized || false };
    }
    return status;
  }
}

const orchestrator = new AgentOrchestrator();
export { orchestrator };

export default {
  orchestrator,
  externalLoader,
  sandboxManager,
  SANDBOX_CONFIG,
  AutoGenAdapter,
  autogenAdapter,
  CrewAIAdapter,
  crewaiAdapter,
  LangGraphAdapter,
  langgraphAdapter,
};
