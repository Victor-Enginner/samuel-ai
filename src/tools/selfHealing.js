/**
 * Pipeline 16: Self-Correction & Self-Healing Loop
 * Motor central de auto-diagnóstico, reparo de argumentos e cura de falhas em tools.
 */

import { existsSync, readdirSync, unlinkSync, statSync } from 'fs';
import { join, dirname, resolve } from 'path';
import { fileURLToPath } from 'url';
import { exec } from 'child_process';
import { promisify } from 'util';
import { healSkill, isHealable } from './healer.js';
import { trackEvent } from '../learning/index.js';

const execAsync = promisify(exec);
const __dirname = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = resolve(__dirname, '../..');

/**
 * Normaliza e auto-repara argumentos mal formatados gerados por LLMs
 * antes ou durante a execução de ferramentas.
 */
export function autoRepairArgs(tool, rawArgs = {}) {
  let args = rawArgs;

  // Se o LLM passou JSON em forma de string:
  if (typeof args === 'string') {
    try {
      args = JSON.parse(args.trim());
    } catch {
      args = { input: args };
    }
  }

  if (!args || typeof args !== 'object' || Array.isArray(args)) {
    args = {};
  }

  const repaired = { ...args };
  const schema = tool?.parameters?.properties || {};

  for (const [param, spec] of Object.entries(schema)) {
    const val = repaired[param];
    if (val === undefined || val === null) continue;

    // 1. String para Array
    if (spec.type === 'array' && typeof val === 'string') {
      repaired[param] = val.includes(',')
        ? val.split(',').map(s => s.trim()).filter(Boolean)
        : [val.trim()];
    }

    // 2. String numérica para Número / Inteiro
    if ((spec.type === 'number' || spec.type === 'integer') && typeof val === 'string') {
      const num = Number(val.trim());
      if (!isNaN(num)) repaired[param] = num;
    }

    // 3. String para Booleano
    if (spec.type === 'boolean' && typeof val === 'string') {
      const lower = val.trim().toLowerCase();
      if (lower === 'true' || lower === '1' || lower === 'sim') repaired[param] = true;
      if (lower === 'false' || lower === '0' || lower === 'nao' || lower === 'não') repaired[param] = false;
    }

    // 4. Normalização de Enum (case-insensitive e aliases)
    if (Array.isArray(spec.enum) && typeof val === 'string') {
      const match = spec.enum.find(e => e.toLowerCase() === val.trim().toLowerCase());
      if (match) {
        repaired[param] = match;
      }
    }

    // 5. Normalização de caminhos de arquivos / diretórios
    if (['path', 'caminho', 'arquivo', 'pasta', 'dir', 'target'].includes(param) && typeof val === 'string') {
      let cleanPath = val.trim().replace(/^["']|["']$/g, '');
      cleanPath = cleanPath.replace(/\\+/g, '/');
      repaired[param] = cleanPath;
    }
  }

  // Auto-detecção de ação padrão se ausente
  if (schema.action && !repaired.action) {
    if (tool.name === 'workspace_bridge') repaired.action = 'workspace_info';
    else if (tool.name === 'security_audit') repaired.action = 'full_audit';
    else if (tool.name === 'public_apis') repaired.action = 'cotacao';
  }

  return repaired;
}

/**
 * Diagnostica a causa raiz de um erro de tool e tenta uma estratégia de auto-recuperação
 */
export async function diagnoseAndSelfHeal(toolName, args, error, tools = []) {
  const errorMsg = String(error?.message || error || '');
  console.log(`  [selfHealing] 🩺 Diagnóstico acionado para "${toolName}": ${errorMsg.slice(0, 100)}`);

  // Estratégia 1: Python Skill Self-Healing (Healer LLM)
  if (isHealable(toolName, args)) {
    console.log(`  [selfHealing] Aplicando cura de script Python para ${args.skill}...`);
    const healResult = await healSkill(args.skill, args.args || {}, errorMsg);
    if (healResult.healed) {
      trackEvent('tool_self_healed', { tool: toolName, strategy: 'python_healer' });
      return { healed: true, result: healResult.result, strategy: 'python_healer' };
    }
  }

  // Estratégia 2: Erro de Caminho / Arquivo não encontrado (file_io, workspace)
  if (/no such file|não encontrado|path.*exist|not found/i.test(errorMsg)) {
    const pathKey = ['path', 'caminho', 'arquivo', 'pasta'].find(k => typeof args[k] === 'string');
    if (pathKey) {
      const originalPath = args[pathKey];
      // Tenta resolver relativo à raiz do workspace do Samuel
      const candidatePath = resolve(PROJECT_ROOT, originalPath);
      if (existsSync(candidatePath)) {
        console.log(`  [selfHealing] 🩹 Caminho corrigido para: ${candidatePath}`);
        const repairedArgs = { ...args, [pathKey]: candidatePath };
        const tool = tools.find(t => t.name === toolName);
        if (tool) {
          const retryResult = await tool.execute(repairedArgs);
          trackEvent('tool_self_healed', { tool: toolName, strategy: 'path_resolution' });
          return { healed: true, result: retryResult, strategy: 'path_resolution' };
        }
      }
    }
  }

  // Estratégia 3: Public APIs com falha de conexão ou dados
  if (toolName === 'public_apis' && args.action === 'cotacao') {
    // Se o par original falhou, tenta retornar ao menos o par base USD-BRL
    if (args.par && args.par !== 'USD-BRL') {
      console.log(`  [selfHealing] 🩹 Tentando fallback de cotação para USD-BRL`);
      const tool = tools.find(t => t.name === toolName);
      if (tool) {
        const retryResult = await tool.execute({ ...args, par: 'USD-BRL' });
        trackEvent('tool_self_healed', { tool: toolName, strategy: 'api_fallback_pair' });
        return { healed: true, result: retryResult, strategy: 'api_fallback_pair' };
      }
    }
  }

  return { healed: false, error: errorMsg };
}

/**
 * Realiza uma auditoria completa de saúde do sistema e limpa/corrige problemas conhecidos
 */
export async function runSystemHealthCheckAndHeal() {
  const checks = [];
  const fixes = [];
  let score = 100;

  // 1. Python Interpreter Check
  try {
    let pyVersion = '';
    for (const cmd of ['python', 'py', 'python3']) {
      try {
        const { stdout } = await execAsync(`${cmd} --version`);
        pyVersion = stdout.trim();
        break;
      } catch { /* continua */ }
    }
    if (pyVersion) {
      checks.push({ component: 'python', status: 'OK', details: pyVersion });
    } else {
      score -= 25;
      checks.push({ component: 'python', status: 'WARN', details: 'Python não detectado no PATH.' });
    }
  } catch (err) {
    score -= 25;
    checks.push({ component: 'python', status: 'ERROR', details: err.message });
  }

  // 2. Git & Workspace Health
  try {
    const { stdout: branch } = await execAsync('git branch --show-current', { cwd: PROJECT_ROOT });
    const { stdout: status } = await execAsync('git status --porcelain', { cwd: PROJECT_ROOT });
    checks.push({
      component: 'git',
      status: 'OK',
      details: `Branch: ${branch.trim()} (${status.trim().split('\n').filter(Boolean).length} alterações locais)`
    });
  } catch (err) {
    score -= 15;
    checks.push({ component: 'git', status: 'WARN', details: `Git warning: ${err.message}` });
  }

  // 3. Limpeza de arquivos temporários órfãos de healing (*.healing, *.tmp)
  try {
    const skillsDir = join(__dirname, 'python-skills');
    if (existsSync(skillsDir)) {
      const files = readdirSync(skillsDir);
      let cleaned = 0;
      for (const f of files) {
        if (f.endsWith('.healing') || f.endsWith('.tmp')) {
          try {
            unlinkSync(join(skillsDir, f));
            cleaned++;
          } catch { /* continua */ }
        }
      }
      if (cleaned > 0) {
        fixes.push(`Removidos ${cleaned} arquivos temporários de healing em python-skills.`);
      }
      checks.push({ component: 'python_skills', status: 'OK', details: `${files.length} scripts inspecionados.` });
    }
  } catch (err) {
    checks.push({ component: 'python_skills', status: 'WARN', details: err.message });
  }

  // 4. Integridade da memória persistente (SQLite)
  try {
    const dbPath = join(PROJECT_ROOT, 'data/samuel.db');
    if (existsSync(dbPath)) {
      const stat = statSync(dbPath);
      checks.push({ component: 'sqlite_memory', status: 'OK', details: `Banco ativo (${Math.round(stat.size / 1024)} KB)` });
    } else {
      checks.push({ component: 'sqlite_memory', status: 'INFO', details: 'Banco SQLite será inicializado sob demanda.' });
    }
  } catch (err) {
    score -= 15;
    checks.push({ component: 'sqlite_memory', status: 'WARN', details: err.message });
  }

  return {
    success: true,
    score: Math.max(0, score),
    status: score >= 85 ? 'Excelente' : score >= 60 ? 'Operacional com ressalvas' : 'Crítico',
    checks,
    fixesApplied: fixes,
    timestamp: new Date().toISOString()
  };
}
