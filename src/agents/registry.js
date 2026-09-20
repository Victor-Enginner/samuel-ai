/**
 * Agent Registry — Registro central de todos os agentes (internos e externos)
 * 
 * Funciona como:
 *   - Catálogo de agentes disponíveis
 *   - Gerenciador de lifecycle (load/unload)
 *   - Resolvedor de dependências
 *   - Controlador de permissões
 */

import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { readdirSync, statSync, readFileSync, existsSync, writeFileSync } from 'fs';
import { v4 as uuidv4 } from 'uuid';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = join(__dirname, '../..');

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// CONFIGURAÇÃO
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const AGENTS_DIR = join(ROOT_DIR, 'src', 'agents');
const EXTERNAL_DIR = join(AGENTS_DIR, 'external');
const PLUGINS_DIR = join(EXTERNAL_DIR, 'plugins');
const ADAPTERS_DIR = join(EXTERNAL_DIR, 'adapters');
const SANDBOX_DIR = join(EXTERNAL_DIR, 'sandbox');
const REGISTRY_FILE = join(ROOT_DIR, 'data', 'agent_registry.json');

// Tipos de agentes
const AGENT_TYPES = {
  INTERNAL: 'internal',      // Agentes nativos (especialistas)
  PLUGIN: 'plugin',         // Plugins instalados
  ADAPTER: 'adapter',        // Adapters para frameworks (AutoGen, CrewAI, etc.)
  EXTERNAL: 'external',      // Agentes de repositórios externos
  CUSTOM: 'custom',         // Skills personalizadas do usuário
};

// Status de agentes
const AGENT_STATUS = {
  REGISTERED: 'registered',  // Registrado mas não carregado
  LOADED: 'loaded',         // Carregado na memória
  ACTIVE: 'active',         // Ativo e disponível
  DISABLED: 'disabled',      // Desativado
  ERROR: 'error',           // Erro de carregamento
};

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// REGISTRY STORE (Persistente)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

class AgentRegistry {
  constructor() {
    this.agents = new Map(); // id -> agentConfig
    this.loadedAgents = new Map(); // id -> agentInstance
    this._ensureDirs();
    this._loadFromDisk();
  }

  _ensureDirs() {
    const dirs = [AGENTS_DIR, EXTERNAL_DIR, PLUGINS_DIR, ADAPTERS_DIR, SANDBOX_DIR];
    dirs.forEach(dir => {
      if (!existsSync(dir)) {
        require('fs').mkdirSync(dir, { recursive: true });
      }
    });
    const dataDir = join(ROOT_DIR, 'data');
    if (!existsSync(dataDir)) {
      require('fs').mkdirSync(dataDir, { recursive: true });
    }
  }

  _loadFromDisk() {
    if (existsSync(REGISTRY_FILE)) {
      try {
        const data = JSON.parse(readFileSync(REGISTRY_FILE, 'utf-8'));
        data.agents?.forEach(agent => {
          this.agents.set(agent.id, agent);
        });
      } catch (err) {
        console.warn('[AgentRegistry] Erro ao carregar registry:', err.message);
      }
    }
    // Registrar agentes internos
    this._registerInternalAgents();
    // Registrar adapters nativos
    this._registerNativeAdapters();
  }

  _saveToDisk() {
    try {
      const data = {
        agents: Array.from(this.agents.values()),
        version: '1.0.0',
        updatedAt: new Date().toISOString(),
      };
      writeFileSync(REGISTRY_FILE, JSON.stringify(data, null, 2), 'utf-8');
    } catch (err) {
      console.error('[AgentRegistry] Erro ao salvar registry:', err.message);
    }
  }

  _registerInternalAgents() {
    // Agentes especialistas já existentes
    const internalAgents = [
      { id: 'pesquisador', name: 'Pesquisador', type: AGENT_TYPES.INTERNAL, status: AGENT_STATUS.ACTIVE, description: 'Encontra referências e fontes', version: '1.0.0' },
      { id: 'roteirista', name: 'Roteirista', type: AGENT_TYPES.INTERNAL, status: AGENT_STATUS.ACTIVE, description: 'Cria estrutura narrativa', version: '1.0.0' },
      { id: 'diretor_visual', name: 'Diretor Visual', type: AGENT_TYPES.INTERNAL, status: AGENT_STATUS.ACTIVE, description: 'Gera prompts de imagem/vídeo', version: '1.0.0' },
      { id: 'editor_assistente', name: 'Editor Assistente', type: AGENT_TYPES.INTERNAL, status: AGENT_STATUS.ACTIVE, description: 'Cria checklist de montagem', version: '1.0.0' },
      { id: 'revisor', name: 'Revisor', type: AGENT_TYPES.INTERNAL, status: AGENT_STATUS.ACTIVE, description: 'Verifica qualidade e riscos', version: '1.0.0' },
      { id: 'publicador', name: 'Publicador', type: AGENT_TYPES.INTERNAL, status: AGENT_STATUS.ACTIVE, description: 'Prepara título, descrição, tags', version: '1.0.0' },
      { id: 'chimera_engine', name: 'Chimera Engine', type: AGENT_TYPES.INTERNAL, status: AGENT_STATUS.ACTIVE, description: 'Simulação multi-agente MITRE ATT&CK', version: '1.0.0' },
    ];
    
    internalAgents.forEach(agent => {
      if (!this.agents.has(agent.id)) {
        this.agents.set(agent.id, agent);
      }
    });
  }

  _registerNativeAdapters() {
    // Adapters que vamos criar
    const nativeAdapters = [
      { id: 'autogen_adapter', name: 'AutoGen Adapter', type: AGENT_TYPES.ADAPTER, status: AGENT_STATUS.REGISTERED, description: 'Adapter para Microsoft AutoGen', version: '1.0.0', framework: 'autogen' },
      { id: 'crewai_adapter', name: 'CrewAI Adapter', type: AGENT_TYPES.ADAPTER, status: AGENT_STATUS.REGISTERED, description: 'Adapter para CrewAI', version: '1.0.0', framework: 'crewai' },
      { id: 'langgraph_adapter', name: 'LangGraph Adapter', type: AGENT_TYPES.ADAPTER, status: AGENT_STATUS.REGISTERED, description: 'Adapter para LangGraph', version: '1.0.0', framework: 'langgraph' },
    ];
    
    nativeAdapters.forEach(adapter => {
      if (!this.agents.has(adapter.id)) {
        this.agents.set(adapter.id, adapter);
      }
    });
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// API PÚBLICA
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  /**
   * Registrar um novo agente
   */
  register(agentConfig) {
    const id = agentConfig.id || uuidv4();
    const agent = {
      id,
      name: agentConfig.name || id,
      type: agentConfig.type || AGENT_TYPES.CUSTOM,
      status: agentConfig.status || AGENT_STATUS.REGISTERED,
      description: agentConfig.description || '',
      version: agentConfig.version || '1.0.0',
      entryPoint: agentConfig.entryPoint,
      permissions: agentConfig.permissions || [],
      dependencies: agentConfig.dependencies || [],
      config: agentConfig.config || {},
      createdAt: agentConfig.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      ...agentConfig,
    };
    
    this.agents.set(id, agent);
    this._saveToDisk();
    return agent;
  }

  /**
   * Desregistrar um agente
   */
  unregister(agentId) {
    const agent = this.agents.get(agentId);
    if (!agent) return false;
    
    // Descarregar se estiver carregado
    if (this.loadedAgents.has(agentId)) {
      this.unload(agentId);
    }
    
    this.agents.delete(agentId);
    this._saveToDisk();
    return true;
  }

  /**
   * Listar todos os agentes
   */
  list(filter = {}) {
    return Array.from(this.agents.values())
      .filter(agent => {
        if (filter.type && agent.type !== filter.type) return false;
        if (filter.status && agent.status !== filter.status) return false;
        if (filter.framework && agent.framework !== filter.framework) return false;
        return true;
      });
  }

  /**
   * Obter um agente pelo ID
   */
  get(agentId) {
    return this.agents.get(agentId);
  }

  /**
   * Carregar um agente na memória
   */
  async load(agentId) {
    const agent = this.agents.get(agentId);
    if (!agent) throw new Error(`Agent ${agentId} not found`);
    if (this.loadedAgents.has(agentId)) return this.loadedAgents.get(agentId);
    
    try {
      let agentInstance;
      
      switch (agent.type) {
        case AGENT_TYPES.INTERNAL:
          agentInstance = await this._loadInternalAgent(agent);
          break;
        case AGENT_TYPES.ADAPTER:
          agentInstance = await this._loadAdapter(agent);
          break;
        case AGENT_TYPES.PLUGIN:
          agentInstance = await this._loadPlugin(agent);
          break;
        case AGENT_TYPES.EXTERNAL:
          agentInstance = await this._loadExternalAgent(agent);
          break;
        default:
          throw new Error(`Unsupported agent type: ${agent.type}`);
      }
      
      agent.status = AGENT_STATUS.LOADED;
      this.loadedAgents.set(agentId, agentInstance);
      this._saveToDisk();
      return agentInstance;
    } catch (err) {
      agent.status = AGENT_STATUS.ERROR;
      agent.error = err.message;
      this._saveToDisk();
      throw err;
    }
  }

  /**
   * Descarregar um agente da memória
   */
  unload(agentId) {
    const agent = this.agents.get(agentId);
    if (!agent) return false;
    
    if (this.loadedAgents.has(agentId)) {
      const instance = this.loadedAgents.get(agentId);
      if (instance && typeof instance.cleanup === 'function') {
        instance.cleanup();
      }
      this.loadedAgents.delete(agentId);
    }
    
    agent.status = AGENT_STATUS.REGISTERED;
    delete agent.error;
    this._saveToDisk();
    return true;
  }

  /**
   * Ativar um agente (carregar e tornar ativo)
   */
  async activate(agentId) {
    await this.load(agentId);
    const agent = this.agents.get(agentId);
    if (agent) {
      agent.status = AGENT_STATUS.ACTIVE;
      this._saveToDisk();
    }
    return this.loadedAgents.get(agentId);
  }

  /**
   * Desativar um agente
   */
  deactivate(agentId) {
    const agent = this.agents.get(agentId);
    if (!agent) return false;
    
    this.unload(agentId);
    agent.status = AGENT_STATUS.DISABLED;
    this._saveToDisk();
    return true;
  }

  /**
   * Chamar um agente para executar uma tarefa
   */
  async execute(agentId, task, options = {}) {
    const agent = await this.activate(agentId);
    if (!agent) throw new Error(`Agent ${agentId} not activated`);
    
    if (typeof agent.execute !== 'function') {
      throw new Error(`Agent ${agentId} has no execute method`);
    }
    
    return agent.execute(task, options);
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// MÉTODOS PRIVADOS DE CARREGAMENTO
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  async _loadInternalAgent(agent) {
    // Agentes internos são carregados do sistema internalAgents.js
    const { runInternalSpecialist, runInternalWorkflow } = await import('./internalAgents.js');
    
    return {
      ...agent,
      execute: (task, options) => {
        // Para workflow completo
        if (options.workflow) {
          return runInternalWorkflow({ ...task, ...options });
        }
        // Para especialista específico
        return runInternalSpecialist(agent.id, task);
      },
      type: AGENT_TYPES.INTERNAL,
    };
  }

  async _loadAdapter(agent) {
    // Carregar adapter do diretório de adapters
    const adapterPath = join(ADAPTERS_DIR, `${agent.id}.js`);
    
    if (!existsSync(adapterPath)) {
      throw new Error(`Adapter file not found: ${adapterPath}`);
    }
    
    const module = await import(adapterPath);
    const AdapterClass = module.default || module[agent.id];
    
    if (!AdapterClass) {
      throw new Error(`No default export in adapter: ${agent.id}`);
    }
    
    const instance = new AdapterClass(agent.config);
    return {
      ...agent,
      ...instance,
      type: AGENT_TYPES.ADAPTER,
    };
  }

  async _loadPlugin(agent) {
    // Carregar plugin do diretório de plugins
    const pluginPath = join(PLUGINS_DIR, agent.id);
    
    if (!existsSync(pluginPath)) {
      throw new Error(`Plugin directory not found: ${pluginPath}`);
    }
    
    const manifestPath = join(pluginPath, 'manifest.json');
    if (!existsSync(manifestPath)) {
      throw new Error(`Plugin manifest not found: ${manifestPath}`);
    }
    
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf-8'));
    const indexPath = join(pluginPath, manifest.main || 'index.js');
    
    const module = await import(indexPath);
    const PluginClass = module.default || module[manifest.name];
    
    if (!PluginClass) {
      throw new Error(`No default export in plugin: ${agent.id}`);
    }
    
    const instance = new PluginClass(manifest.config);
    return {
      ...agent,
      ...manifest,
      ...instance,
      type: AGENT_TYPES.PLUGIN,
    };
  }

  async _loadExternalAgent(agent) {
    // Carregar agente externo (de repositório GitHub)
    // Implementação será adicionada no externalLoader.js
    throw new Error('External agent loading not yet implemented');
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// STATIC INSTANCE
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  static _instance = null;
  static getInstance() {
    if (!this._instance) {
      this._instance = new AgentRegistry();
    }
    return this._instance;
  }
}

// Exportar instância singleton
export const registry = AgentRegistry.getInstance();
export default registry;
