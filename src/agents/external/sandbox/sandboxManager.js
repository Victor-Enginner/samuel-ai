/**
 * Sandbox Manager — Gerenciador de ambiente isolado para agentes externos
 * 
 * Fornece:
 *   - Isolamento de processo usando child_process
 *   - Limite de recursos (CPU, memória, tempo)
 *   - Validação de segurança de código
 *   - Execução em ambiente controlado
 */

import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'fs';
import { exec, spawn, fork } from 'child_process';
import { promisify } from 'util';
import { v4 as uuidv4 } from 'uuid';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = join(__dirname, '../../../..');

const execAsync = promisify(exec);

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// CONFIGURAÇÃO DE SEGURANÇA
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const SANDBOX_CONFIG = {
  // Limites de recursos
  maxCpuUsage: 80,           // % de CPU máximo
  maxMemoryMB: 512,          // MB de memória máximo
  maxExecutionTimeMs: 30000, // 30 segundos de timeout padrão
  maxFileSizeKB: 1024,       // 1MB de tamanho máximo de arquivo
  
  // Permissões
  allowedModules: [
    'fs',
    'path',
    'url',
    'util',
    'child_process',
    'http',
    'https',
    'crypto',
    'events',
    'stream',
    'buffer',
    'querystring',
    'string_decoder',
    'punycode',
  ],
  
  // Módulos bloqueados
  blockedModules: [
    'vm',
    'v8',
    'perf_hooks',
    'module',
    'require',
    'assert',
    'console', // Vamos permitir console mas monitorar
    'timers',
    'worker_threads',
  ],
  
  // Operações bloqueadas
  blockedOperations: [
    'eval',
    'Function',
    'setTimeout',
    'setInterval',
    'clearTimeout',
    'clearInterval',
    'Buffer.allocUnsafe',
    'require',
    'process.exit',
    'process.binding',
  ],
  
  // Caminhos permitidos para leitura/escrita
  allowedPaths: [
    join(ROOT_DIR, 'src', 'agents', 'external', 'sandbox'),
    join(ROOT_DIR, 'data', 'sandbox'),
  ],
  
  // Temp directory
  tempDir: join(ROOT_DIR, 'data', 'sandbox', 'temp'),
  
  // Sandbox directory
  sandboxDir: join(ROOT_DIR, 'data', 'sandbox'),
};

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// CLASSE PRINCIPAL
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

class SandboxManager {
  constructor() {
    this.sandboxes = new Map(); // ID -> sandbox info
    this.activeProcesses = new Map(); // PID -> process info
    this._ensureDirs();
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // INICIALIZAÇÃO
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  _ensureDirs() {
    const dirs = [
      SANDBOX_CONFIG.sandboxDir,
      SANDBOX_CONFIG.tempDir,
    ];
    
    dirs.forEach(dir => {
      if (!existsSync(dir)) {
        mkdirSync(dir, { recursive: true });
      }
    });
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // CRIAÇÃO DE SANDBOX
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  /**
   * Criar um novo sandbox isolado
   * 
   * @param {Object} options - Opções do sandbox
   * @param {string} options.agentId - ID do agente associado
   * @param {string} options.name - Nome do sandbox
   * @param {Object} options.config - Configuração customizada
   * @returns {Promise<Object>} - Informações do sandbox
   */
  async createSandbox(options = {}) {
    const {
      agentId,
      name,
      config = {},
    } = options;

    const sandboxId = name || uuidv4();
    const sandboxPath = join(SANDBOX_CONFIG.sandboxDir, sandboxId);

    // Criar diretório do sandbox
    if (!existsSync(sandboxPath)) {
      mkdirSync(sandboxPath, { recursive: true });
    }

    // Criar sandbox wrapper script
    const wrapperPath = join(sandboxPath, '_sandbox_wrapper.js');
    const wrapperCode = this._createWrapperScript(sandboxId, config);
    writeFileSync(wrapperPath, wrapperCode, 'utf-8');

    // Criar package.json isolado
    const pkgPath = join(sandboxPath, 'package.json');
    writeFileSync(pkgPath, JSON.stringify({
      name: `_sandbox_${sandboxId}`,
      version: '1.0.0',
      type: 'module',
      private: true,
    }, null, 2), 'utf-8');

    const sandbox = {
      id: sandboxId,
      agentId,
      path: sandboxPath,
      wrapperPath,
      createdAt: new Date().toISOString(),
      status: 'created',
      config: {
        ...SANDBOX_CONFIG,
        ...config,
      },
      permissions: config.permissions || [],
    };

    this.sandboxes.set(sandboxId, sandbox);
    return sandbox;
  }

  /**
   * Criar script wrapper para sandbox
   */
  _createWrapperScript(sandboxId, config) {
    return `
// Samuel AI Sandbox Wrapper
// ID: ${sandboxId}
// Created: ${new Date().toISOString()}

import { createRequire } from 'module';
const require = createRequire(import.meta.url);

// Variáveis de ambiente seguras
const safeEnv = {
  NODE_ENV: process.env.NODE_ENV || 'production',
  SANDBOX_ID: '${sandboxId}',
};

// Limitar recursos
const startTime = Date.now();
const MAX_TIME = ${config.maxExecutionTimeMs || SANDBOX_CONFIG.maxExecutionTimeMs};

// Função de validação de segurança
function validateSafety(obj, path = '') {
  const unsafePatterns = [
    /require\s*\(/,
    /import\s*\(/,
    /eval\s*\(/,
    /Function\s*\(/,
    /new\s+Function/,
    /process\.exit/,
    /process\.binding/,
    /\.constructor\s*\(/,
  ];

  for (const pattern of unsafePatterns) {
    if (typeof obj === 'string' && pattern.test(obj)) {
      throw new Error(\`Safety violation: Unsafe pattern detected in \${path}: \${obj}\`);
    }
    if (typeof obj === 'function' && obj.toString().match(pattern)) {
      throw new Error(\`Safety violation: Unsafe pattern in function at \${path}\`);
    }
  }

  return obj;
}

// Função de execução segura
async function safeExecute(modulePath, exportName = 'default') {
  const timeout = setTimeout(() => {
    throw new Error(\`Execution timeout after \${MAX_TIME}ms\`);
  }, MAX_TIME);

  try {
    // Limitar memória
    const memoryLimit = ${config.maxMemoryMB || SANDBOX_CONFIG.maxMemoryMB} * 1024 * 1024;
    if (global.gc) {
      global.gc();
    }

    // Validar módulo
    const fs = await import('fs');
    const moduleContent = fs.readFileSync(modulePath, 'utf-8');
    validateSafety(moduleContent, modulePath);

    // Carregar módulo
    const module = await import(modulePath);
    
    // Validar export
    const exported = module[exportName] || module.default;
    if (!exported) {
      throw new Error(\`Export \${exportName} not found in \${modulePath}\`);
    }

    validateSafety(exported, \`export \${exportName}\`);

    clearTimeout(timeout);
    return exported;
  } catch (err) {
    clearTimeout(timeout);
    console.error('[Sandbox] Error:', err.message);
    throw err;
  }
}

// API do Sandbox
export const sandboxApi = {
  execute: async (code) => {
    // Validar código antes de executar
    validateSafety(code, 'input code');
    
    const __dirname = import.meta.dirname || '.';
    const tempPath = require('path').join(__dirname, '..', 'temp', \`sandbox_\${sandboxId}_\${Date.now()}.mjs\`);
    require('fs').writeFileSync(tempPath, code, 'utf-8');
    
    const result = await safeExecute(tempPath);
    
    // Limpar
    try { require('fs').unlinkSync(tempPath); } catch { /* ignore */ }
    
    return result;
  },
  
  executeModule: async (modulePath) => {
    return safeExecute(modulePath);
  },
  
  validate: validateSafety,
  
  getEnv: () => ({ ...safeEnv }),
  
  getConfig: () => ({
    sandboxId: '${sandboxId}',
    maxTime: MAX_TIME,
    maxMemory: ${config.maxMemoryMB || SANDBOX_CONFIG.maxMemoryMB} * 1024 * 1024,
  }),
};

// Exportar API
export default sandboxApi;
    `;
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // EXECUÇÃO EM SANDBOX
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  /**
   * Executar código em sandbox
   * 
   * @param {Object} options - Opções de execução
   * @param {string} options.sandboxId - ID do sandbox
   * @param {string} options.code - Código a executar
   * @param {number} options.timeout - Timeout customizado
   * @returns {Promise<Object>} - Resultado da execução
   */
  async executeInSandbox(options = {}) {
    const {
      sandboxId,
      code,
      timeout = SANDBOX_CONFIG.maxExecutionTimeMs,
    } = options;

    const sandbox = this.sandboxes.get(sandboxId);
    if (!sandbox) {
      throw new Error(`Sandbox ${sandboxId} not found`);
    }

    try {
      // Validar código antes de executar
      this._validateCode(code);

      // Executar em processo separado
      const result = await this._executeInProcess(sandbox, code, timeout);
      return {
        success: true,
        result,
        sandboxId,
        executionTime: Date.now() - sandbox.createdAt,
      };
    } catch (err) {
      return {
        success: false,
        error: err.message,
        sandboxId,
      };
    }
  }

  /**
   * Executar módulo em sandbox
   * 
   * @param {Object} options - Opções de execução
   * @param {string} options.sandboxId - ID do sandbox
   * @param {string} options.modulePath - Caminho do módulo
   * @returns {Promise<Object>} - Resultado da execução
   */
  async executeModuleInSandbox(options = {}) {
    const {
      sandboxId,
      modulePath,
    } = options;

    const sandbox = this.sandboxes.get(sandboxId);
    if (!sandbox) {
      throw new Error(`Sandbox ${sandboxId} not found`);
    }

    // Validar que o módulo está dentro do sandbox
    if (!modulePath.startsWith(sandbox.path)) {
      throw new Error(`Module path must be inside sandbox: ${modulePath}`);
    }

    // Validar módulo
    this._validateFile(modulePath);

    try {
      // Executar usando child_process fork
      const result = await this._executeModuleInProcess(sandbox, modulePath);
      return {
        success: true,
        result,
        sandboxId,
        modulePath,
      };
    } catch (err) {
      return {
        success: false,
        error: err.message,
        sandboxId,
        modulePath,
      };
    }
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // EXECUÇÃO EM PROCESSO SEPARADO
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  /**
   * Executar código em processo separado
   */
  async _executeInProcess(sandbox, code, timeout) {
    return new Promise((resolve, reject) => {
      const sandboxPath = sandbox.path;
      const tempFile = join(sandboxPath, `_exec_${Date.now()}.mjs`);
      
      // Escrever código temporário
      writeFileSync(tempFile, code, 'utf-8');

      // Criar processo com limite de recursos
      const child = fork(tempFile, [], {
        cwd: sandboxPath,
        stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
        execArgv: [
          '--max-old-space-size=' + SANDBOX_CONFIG.maxMemoryMB,
          '--unhandled-rejections=strict',
        ],
      });

      // Guardar referência do processo
      this.activeProcesses.set(child.pid, {
        child,
        sandboxId: sandbox.id,
        createdAt: Date.now(),
      });

      // Configurar timeout
      const timeoutId = setTimeout(() => {
        child.kill('SIGTERM');
        reject(new Error(`Execution timeout after ${timeout}ms`));
      }, timeout);

      // Coletar saída
      let stdout = '';
      let stderr = '';
      
      child.stdout?.on('data', (data) => {
        stdout += data.toString();
      });

      child.stderr?.on('data', (data) => {
        stderr += data.toString();
      });

      // Lidar com término
      child.on('exit', (code, signal) => {
        clearTimeout(timeoutId);
        this.activeProcesses.delete(child.pid);

        // Limpar arquivo temporário
        try { require('fs').unlinkSync(tempFile); } catch { /* ignore */ }

        if (code === 0) {
          try {
            const result = stdout || (signal ? `Terminated by signal: ${signal}` : 'Success');
            resolve(result);
          } catch (err) {
            reject(err);
          }
        } else {
          reject(new Error(`Process exited with code ${code}: ${stderr}`));
        }
      });

      child.on('error', (err) => {
        clearTimeout(timeoutId);
        this.activeProcesses.delete(child.pid);
        try { require('fs').unlinkSync(tempFile); } catch { /* ignore */ }
        reject(err);
      });

      // Enviar código via IPC se precisar
      if (child.send) {
        child.send({ code, tempFile });
      }
    });
  }

  /**
   * Executar módulo em processo separado
   */
  async _executeModuleInProcess(sandbox, modulePath) {
    return new Promise((resolve, reject) => {
      const child = fork(modulePath, [], {
        cwd: sandbox.path,
        stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
        execArgv: [
          '--max-old-space-size=' + SANDBOX_CONFIG.maxMemoryMB,
          '--unhandled-rejections=strict',
        ],
      });

      this.activeProcesses.set(child.pid, {
        child,
        sandboxId: sandbox.id,
        createdAt: Date.now(),
      });

      let stdout = '';
      let stderr = '';
      let result = null;

      child.stdout?.on('data', (data) => {
        stdout += data.toString();
      });

      child.stderr?.on('data', (data) => {
        stderr += data.toString();
      });

      child.on('message', (msg) => {
        if (msg.type === 'result') {
          result = msg.data;
        }
      });

      child.on('exit', (code) => {
        this.activeProcesses.delete(child.pid);

        if (code === 0) {
          resolve(result || stdout);
        } else {
          reject(new Error(`Module exited with code ${code}: ${stderr}`));
        }
      });

      child.on('error', (err) => {
        this.activeProcesses.delete(child.pid);
        reject(err);
      });
    });
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // VALIDAÇÃO DE SEGURANÇA
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  /**
   * Validar código antes de execução
   */
  _validateCode(code) {
    if (typeof code !== 'string') {
      throw new Error('Code must be a string');
    }

    // Verificar tamanho
    if (code.length > SANDBOX_CONFIG.maxFileSizeKB * 1024) {
      throw new Error(`Code exceeds maximum size of ${SANDBOX_CONFIG.maxFileSizeKB}KB`);
    }

    // Verificar padrões perigosos
    const dangerousPatterns = [
      // Require dinâmico
      /require\s*\(/,
      /import\s*\(/,
      
      // Eval e constructors
      /eval\s*\(/,
      /new\s+Function/,
      /Function\s*\(/,
      /\.constructor\s*\(/,
      
      // Process operations
      /process\.exit/,
      /process\.binding/,
      /process\.kill/,
      /process\.abort/,
      
      // System access
      /child_process\.exec/,
      /child_process\.spawn/,
      /child_process\.fork/,
      
      // File system dangerous operations
      /fs\.unlink/,
      /fs\.rm/,
      /fs\.rmdir/,
      /fs\.rename/,
      /fs\.chmod/,
      
      // Network operations
      /new\s+WebSocket/,
      /new\s+Socket/,
      /require\('net'{/,
      /require\('dgram'{/,
      
      // Memory operations
      /Buffer\.allocUnsafe/,
      /Buffer\.from/,
      
      // Module loading
      /__non_webpack_require__/,
      /__webpack_require__/,
      /global\.require/,
    ];

    for (const pattern of dangerousPatterns) {
      if (pattern.test(code)) {
        throw new Error(`Dangerous pattern detected: ${pattern.toString().replace(/\\/g, '')}`);
      }
    }

    // Verificar imports permitidos
    const importRegex = /from\s+['"]([^'"\)]+)['"]/g;
    let match;
    while ((match = importRegex.exec(code)) !== null) {
      const moduleName = match[1];
      if (!SANDBOX_CONFIG.allowedModules.includes(moduleName)) {
        throw new Error(`Blocked module import: ${moduleName}`);
      }
    }

    return true;
  }

  /**
   * Validar arquivo antes de execução
   */
  _validateFile(filePath) {
    if (!existsSync(filePath)) {
      throw new Error(`File not found: ${filePath}`);
    }

    const content = readFileSync(filePath, 'utf-8');
    this._validateCode(content);

    // Verificar que o arquivo está em um caminho permitido
    const allowedPath = SANDBOX_CONFIG.allowedPaths.some(p => filePath.startsWith(p));
    if (!allowedPath) {
      throw new Error(`File path not allowed: ${filePath}`);
    }

    return true;
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // MONITORAMENTO
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  /**
   * Monitorar uso de CPU e memória
   */
  async monitorResources() {
    const processes = [];
    
    for (const [pid, info] of this.activeProcesses) {
      try {
        const { execSync } = await import('child_process');
        
        // CPU usage (Windows)
        let cpuUsage = 0;
        let memoryUsage = 0;
        
        try {
          // Tentar capturar uso de CPU (plataforma específica)
          if (process.platform === 'win32') {
            const output = execSync(`wmic process where "PID=${pid}" get PercentProcessorTime`, {
              encoding: 'utf-8',
            });
            const match = output.match(/\d+/);
            cpuUsage = match ? parseFloat(match[0]) : 0;
          }
        } catch { /* ignore */ }

        try {
          // Memória (cross-platform via ps)
          const output = execSync(`ps -p ${pid} -o %mem,rss=`, {
            encoding: 'utf-8',
          });
          const lines = output.trim().split('\n');
          if (lines.length > 1) {
            const [memPercent, rss] = lines[1].trim().split(/\s+/);
            memoryUsage = parseFloat(memPercent) || 0;
          }
        } catch { /* ignore */ }

        processes.push({
          pid,
          sandboxId: info.sandboxId,
          cpuUsage,
          memoryUsage,
          uptime: Date.now() - info.createdAt,
        });

        // Verificar se excedeu limites
        if (cpuUsage > SANDBOX_CONFIG.maxCpuUsage) {
          console.warn(`[Sandbox] High CPU usage (${cpuUsage}%) for PID ${pid}`);
        }
        
        if (memoryUsage > (SANDBOX_CONFIG.maxMemoryMB / 100)) {
          console.warn(`[Sandbox] High memory usage (${memoryUsage}%) for PID ${pid}`);
        }
      } catch (err) {
        console.error(`[Sandbox] Error monitoring PID ${pid}:`, err.message);
      }
    }

    return processes;
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // GERENCIAMENTO DE SANDBOX
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  /**
   * Listar sandboxes ativos
   */
  listSandboxes() {
    return Array.from(this.sandboxes.values()).map(sandbox => ({
      id: sandbox.id,
      agentId: sandbox.agentId,
      path: sandbox.path,
      status: sandbox.status,
      createdAt: sandbox.createdAt,
    }));
  }

  /**
   * Destruir um sandbox
   */
  async destroySandbox(sandboxId) {
    const sandbox = this.sandboxes.get(sandboxId);
    if (!sandbox) {
      throw new Error(`Sandbox ${sandboxId} not found`);
    }

    // Terminar todos os processos do sandbox
    for (const [pid, info] of this.activeProcesses) {
      if (info.sandboxId === sandboxId) {
        try {
          process.kill(pid, 'SIGTERM');
          this.activeProcesses.delete(pid);
        } catch { /* ignore */ }
      }
    }

    // Remover diretório do sandbox
    try {
      const { rmSync } = await import('fs');
      rmSync(sandbox.path, { recursive: true, force: true });
    } catch (err) {
      console.error(`[Sandbox] Error removing sandbox directory:`, err.message);
    }

    this.sandboxes.delete(sandboxId);
    return true;
  }

  /**
   * Limpar todos os sandboxes
   */
  async clearAllSandboxes() {
    const sandboxIds = Array.from(this.sandboxes.keys());
    
    for (const id of sandboxIds) {
      try {
        await this.destroySandbox(id);
      } catch (err) {
        console.error(`[Sandbox] Error destroying sandbox ${id}:`, err.message);
      }
    }

    return true;
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // GETTERS
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  get sandboxCount() {
    return this.sandboxes.size;
  }

  get activeProcessCount() {
    return this.activeProcesses.size;
  }
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// SINGLETON
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const sandboxManager = new SandboxManager();
export default sandboxManager;

// Exportar configuração
export { SANDBOX_CONFIG };
