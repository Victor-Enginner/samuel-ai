/**
 * External Agent Loader — Carregador de agentes de repositórios externos
 * 
 * Suporta:
 *   - Importação de repositórios GitHub
 *   - Instalação de pacotes npm
 *   - Carregamento de módulos ES6/CommonJS
 *   - Sandboxing com VM2 (opcional)
 */

import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { existsSync, readFileSync, writeFileSync, mkdirSync, rmSync } from 'fs';
import { execSync } from 'child_process';
import { registry } from '../registry.js';
import { v4 as uuidv4 } from 'uuid';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = join(__dirname, '../../../..');
const EXTERNAL_AGENTS_DIR = join(ROOT_DIR, 'src', 'agents', 'external', 'imported');

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// TIPOS DE FONTES
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const SOURCE_TYPES = {
  GITHUB: 'github',
  NPM: 'npm',
  LOCAL: 'local',
  URL: 'url',
};

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// CLASSE PRINCIPAL
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

class ExternalAgentLoader {
  constructor() {
    this._ensureDirs();
  }

  _ensureDirs() {
    if (!existsSync(EXTERNAL_AGENTS_DIR)) {
      mkdirSync(EXTERNAL_AGENTS_DIR, { recursive: true });
    }
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // IMPORTAÇÃO DE REPOSITÓRIOS
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  /**
   * Importar agente de um repositório GitHub
   * 
   * @param {Object} config - Configuração de importação
   * @param {string} config.repo - Repositório no formato "owner/repo"
   * @param {string} [config.branch='main'] - Branch a ser clonado
   * @param {string} [config.subPath=''] - Subpath dentro do repo (ex: "agents/my-agent")
   * @param {string} [config.name] - Nome do agente (gerado automaticamente se não fornecido)
   * @param {Object} [config.overrides] - Overrides para o manifest.json
   * @returns {Promise<Object>} - Agente registrado
   */
  async importFromGitHub(config) {
    const {
      repo,
      branch = 'main',
      subPath = '',
      name: customName,
      overrides = {},
    } = config;

    if (!repo) throw new Error('Repository URL is required');
    
    const repoUrl = `https://github.com/${repo}`;
    const repoName = repo.replace(/\//g, '_');
    const agentId = customName || `${repoName}_${Date.now()}`;
    const targetDir = join(EXTERNAL_AGENTS_DIR, agentId);

    try {
      // 1. Clonar repositório (ou fazer pull se já existir)
      this._log(`Clonando repositório: ${repoUrl}`);
      if (existsSync(targetDir)) {
        this._log(`Atualizando repositório existente: ${repoUrl}`);
        execSync(`cd "${targetDir}" && git pull origin ${branch}`, { 
          stdio: 'inherit',
          shell: true 
        });
      } else {
        execSync(`git clone --depth 1 --branch ${branch} ${repoUrl} "${targetDir}"`, {
          stdio: 'inherit',
          shell: true
        });
      }

      // 2. Verificar se existe manifest.json
      let manifestPath = join(targetDir, subPath, 'manifest.json');
      let manifest;
      
      if (existsSync(manifestPath)) {
        manifest = JSON.parse(readFileSync(manifestPath, 'utf-8'));
      } else {
        // Tentar encontrar manifest.json em subdiretórios
        const files = this._findFiles(targetDir, 'manifest.json');
        if (files.length > 0) {
          manifestPath = files[0];
          manifest = JSON.parse(readFileSync(manifestPath, 'utf-8'));
        } else {
          // Criar manifest.json padrão
          manifest = this._createDefaultManifest(repo, agentId);
          writeFileSync(join(targetDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf-8');
        }
      }

      // 3. Aplicar overrides
      manifest = { ...manifest, ...overrides };

      // 4. Registrar agente
      const agent = registry.register({
        id: agentId,
        name: manifest.name || customName || agentId,
        type: 'external',
        description: manifest.description || `Agente importado de ${repo}`,
        entryPoint: join(targetDir, subPath, manifest.main || 'index.js'),
        source: {
          type: SOURCE_TYPES.GITHUB,
          repo,
          branch,
          subPath,
          url: repoUrl,
        },
        manifest,
        permissions: manifest.permissions || [],
        dependencies: manifest.dependencies || [],
      });

      this._log(`✅ Agente ${agentId} importado com sucesso`);
      return agent;

    } catch (err) {
      // Limpar em caso de erro
      if (existsSync(targetDir)) {
        rmSync(targetDir, { recursive: true, force: true });
      }
      throw new Error(`Failed to import from GitHub: ${err.message}`);
    }
  }

  /**
   * Importar agente de um pacote npm
   */
  async importFromNpm(config) {
    const {
      package: pkgName,
      version,
      name: customName,
      overrides = {},
    } = config;

    if (!pkgName) throw new Error('Package name is required');

    const agentId = customName || `${pkgName.replace(/[/@\\]/g, '_')}_npm`;
    const targetDir = join(EXTERNAL_AGENTS_DIR, agentId);

    try {
      this._log(`Instalando pacote npm: ${pkgName}`);
      
      // Instalar pacote localmente
      const npmCmd = version 
        ? `npm install ${pkgName}@${version} --prefix "${targetDir}"`
        : `npm install ${pkgName} --prefix "${targetDir}"`;
      
      execSync(npmCmd, {
        stdio: 'inherit',
        shell: true,
        cwd: targetDir,
      });

      // Tentar carregar package.json para obter informações
      const pkgPath = join(targetDir, 'node_modules', pkgName, 'package.json');
      let manifest;
      
      if (existsSync(pkgPath)) {
        const pkgJson = JSON.parse(readFileSync(pkgPath, 'utf-8'));
        manifest = {
          name: pkgJson.name,
          description: pkgJson.description,
          version: pkgJson.version,
          main: pkgJson.main || 'index.js',
          ...overrides,
        };
      } else {
        manifest = this._createDefaultManifest(pkgName, agentId);
      }

      // Registrar agente
      const agent = registry.register({
        id: agentId,
        name: manifest.name || customName || agentId,
        type: 'external',
        description: manifest.description || `Agente do pacote npm ${pkgName}`,
        entryPoint: join(targetDir, 'node_modules', pkgName, manifest.main),
        source: {
          type: SOURCE_TYPES.NPM,
          package: pkgName,
          version,
        },
        manifest,
        permissions: manifest.permissions || [],
        dependencies: [pkgName],
      });

      this._log(`✅ Agente npm ${agentId} importado com sucesso`);
      return agent;

    } catch (err) {
      if (existsSync(targetDir)) {
        rmSync(targetDir, { recursive: true, force: true });
      }
      throw new Error(`Failed to import from npm: ${err.message}`);
    }
  }

  /**
   * Importar agente de uma URL (arquivo .js ou .json)
   */
  async importFromUrl(config) {
    const { url, name: customName, overrides = {} } = config;
    
    if (!url) throw new Error('URL is required');

    const agentId = customName || `url_agent_${Date.now()}`;
    const targetFile = join(EXTERNAL_AGENTS_DIR, `${agentId}.js`);

    try {
      // Baixar arquivo (usando fetch ou wget)
      this._log(`Baixando de URL: ${url}`);
      
      // Usar fetch para baixar
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }
      
      const content = await response.text();
      
      // Salvar arquivo
      writeFileSync(targetFile, content, 'utf-8');

      // Criar manifest
      const manifest = this._createDefaultManifest(url, agentId);

      // Registrar agente
      const agent = registry.register({
        id: agentId,
        name: customName || agentId,
        type: 'external',
        description: `Agente importado de ${url}`,
        entryPoint: targetFile,
        source: {
          type: SOURCE_TYPES.URL,
          url,
        },
        manifest,
        ...overrides,
      });

      this._log(`✅ Agente URL ${agentId} importado com sucesso`);
      return agent;

    } catch (err) {
      if (existsSync(targetFile)) {
        rmSync(targetFile, { force: true });
      }
      throw new Error(`Failed to import from URL: ${err.message}`);
    }
  }

  /**
   * Importar agente de diretório local
   */
  async importFromLocal(config) {
    const { path: localPath, name: customName, overrides = {} } = config;
    
    if (!localPath) throw new Error('Local path is required');
    
    const fullPath = join(ROOT_DIR, localPath);
    if (!existsSync(fullPath)) {
      throw new Error(`Path not found: ${fullPath}`);
    }

    const agentId = customName || `local_${Date.now()}`;
    const targetDir = join(EXTERNAL_AGENTS_DIR, agentId);

    try {
      // Copiar ou linking para o diretório
      this._log(`Importando de path local: ${fullPath}`);
      
      // Criar link simbólico ou copiar
      execSync(`ln -sf "${fullPath}" "${targetDir}"`, {
        stdio: 'inherit',
        shell: true,
      });

      // Tentar carregar manifest
      let manifestPath = join(targetDir, 'manifest.json');
      let manifest;
      
      if (existsSync(manifestPath)) {
        manifest = JSON.parse(readFileSync(manifestPath, 'utf-8'));
      } else {
        manifest = this._createDefaultManifest(localPath, agentId);
      }

      // Registrar agente
      const agent = registry.register({
        id: agentId,
        name: manifest.name || customName || agentId,
        type: 'external',
        description: manifest.description || `Agente local: ${localPath}`,
        entryPoint: join(targetDir, manifest.main || 'index.js'),
        source: {
          type: SOURCE_TYPES.LOCAL,
          path: localPath,
        },
        manifest,
        ...overrides,
      });

      this._log(`✅ Agente local ${agentId} importado com sucesso`);
      return agent;

    } catch (err) {
      if (existsSync(targetDir)) {
        rmSync(targetDir, { recursive: true, force: true });
      }
      throw new Error(`Failed to import from local: ${err.message}`);
    }
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // UTILITÁRIOS
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  _log(message) {
    console.log(`[ExternalLoader] ${message}`);
  }

  _findFiles(dir, filename) {
    const results = [];
    const entries = require('fs').readdirSync(dir, { withFileTypes: true });
    
    for (const entry of entries) {
      const fullPath = join(dir, entry.name);
      if (entry.isFile() && entry.name === filename) {
        results.push(fullPath);
      } else if (entry.isDirectory()) {
        results.push(...this._findFiles(fullPath, filename));
      }
    }
    return results;
  }

  _createDefaultManifest(source, agentId) {
    return {
      name: agentId,
      description: `Agente importado de ${source}`,
      version: '1.0.0',
      main: 'index.js',
      type: 'agent',
      permissions: [],
      dependencies: [],
      config: {},
    };
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // REMOÇÃO DE AGENTES EXTERNOS
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  /**
   * Remover um agente externo importado
   */
  async remove(agentId) {
    const agent = registry.get(agentId);
    if (!agent) throw new Error(`Agent ${agentId} not found`);
    
    if (agent.source?.type !== SOURCE_TYPES.GITHUB && 
        agent.source?.type !== SOURCE_TYPES.NPM &&
        agent.source?.type !== SOURCE_TYPES.URL) {
      throw new Error(`Cannot remove non-external agent: ${agentId}`);
    }

    // Remover do registry
    registry.unregister(agentId);

    // Remover diretório físico
    const agentDir = join(EXTERNAL_AGENTS_DIR, agentId);
    if (existsSync(agentDir)) {
      rmSync(agentDir, { recursive: true, force: true });
    }

    this._log(`✅ Agente externo ${agentId} removido`);
    return true;
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // ATUALIZAÇÃO DE AGENTES
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  /**
   * Atualizar um agente externo (git pull)
   */
  async update(agentId) {
    const agent = registry.get(agentId);
    if (!agent) throw new Error(`Agent ${agentId} not found`);
    
    if (agent.source?.type !== SOURCE_TYPES.GITHUB) {
      throw new Error(`Cannot update non-GitHub agent: ${agentId}`);
    }

    const targetDir = join(EXTERNAL_AGENTS_DIR, agentId);
    if (!existsSync(targetDir)) {
      throw new Error(`Agent directory not found: ${targetDir}`);
    }

    try {
      this._log(`Atualizando agente ${agentId}...`);
      execSync(`cd "${targetDir}" && git pull origin ${agent.source.branch || 'main'}`, {
        stdio: 'inherit',
        shell: true,
      });
      
      this._log(`✅ Agente ${agentId} atualizado`);
      return true;
    } catch (err) {
      throw new Error(`Failed to update agent: ${err.message}`);
    }
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // LISTAGEM
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  /**
   * Listar agentes externos importados
   */
  list() {
    return registry.list({ type: 'external' });
  }

  /**
   * Verificar status de um agente
   */
  async status(agentId) {
    const agent = registry.get(agentId);
    if (!agent) throw new Error(`Agent ${agentId} not found`);

    const targetDir = join(EXTERNAL_AGENTS_DIR, agentId);
    const exists = existsSync(targetDir);

    let version = null;
    if (agent.source?.type === SOURCE_TYPES.GITHUB && exists) {
      try {
        const gitCmd = `cd "${targetDir}" && git rev-parse --short HEAD`;
        version = execSync(gitCmd, { encoding: 'utf-8', shell: true }).trim();
      } catch { /* ignore */ }
    }

    return {
      id: agentId,
      exists,
      type: agent.source?.type,
      version,
      path: targetDir,
      status: agent.status,
    };
  }
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// SINGLETON
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const loader = new ExternalAgentLoader();
export default loader;
