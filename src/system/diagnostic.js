/**
 * Diagnostico geral do Samuel.
 * Coleta uma linha de vida curta e estruturada sem depender do LLM.
 */

import { existsSync, readdirSync, statSync } from 'fs';
import { join } from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';
import { getDb } from '../memory/index.js';
import { getOllamaStatus, listProviders } from '../llm/router.js';
import { listVoices } from '../tts/index.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..', '..');
const DATA_DIR = join(ROOT, 'data');
const DB_PATH = join(DATA_DIR, 'samuel.db');
const NATIVE_TOOLS_DIR = join(ROOT, 'src', 'tools', 'native');
const USER_TOOLS_DIR = join(ROOT, 'src', 'tools', 'user-tools');
const PYTHON_SKILLS_DIR = join(ROOT, 'src', 'tools', 'python-skills');

function safeCountJs(dir) {
  try {
    return existsSync(dir) ? readdirSync(dir).filter(f => f.endsWith('.js')).length : 0;
  } catch {
    return 0;
  }
}

function safeCountPy(dir) {
  try {
    return existsSync(dir) ? readdirSync(dir).filter(f => f.endsWith('.py') && !f.startsWith('_')).length : 0;
  } catch {
    return 0;
  }
}

function tableCount(db, table) {
  try {
    const rows = db.exec(`SELECT COUNT(*) AS n FROM ${table}`);
    return rows?.[0]?.values?.[0]?.[0] ?? 0;
  } catch {
    return null;
  }
}

function getDbInfo() {
  const db = getDb();
  if (!db) {
    return { ok: false, path: DB_PATH, message: 'Banco ainda nao inicializado.' };
  }

  const exists = existsSync(DB_PATH);
  const sizeBytes = exists ? statSync(DB_PATH).size : 0;
  const tables = {
    facts: tableCount(db, 'facts'),
    history: tableCount(db, 'history'),
    sessions: tableCount(db, 'sessions'),
    logs: tableCount(db, 'logs'),
    response_cache: tableCount(db, 'response_cache'),
  };

  const missing = Object.entries(tables).filter(([, count]) => count === null).map(([name]) => name);
  return {
    ok: missing.length === 0,
    path: DB_PATH,
    exists,
    sizeBytes,
    tables,
    message: missing.length
      ? `Banco inicializado, mas nao consegui ler: ${missing.join(', ')}.`
      : 'Banco SQLite acessivel.',
  };
}

async function getVoiceInfo() {
  try {
    const voices = await listVoices();
    const available = voices.filter(v => v.available);
    return {
      ok: available.length > 0,
      available: available.length,
      total: voices.length,
      defaultVoice: process.env.TTS_VOICE || 'faber',
      voices: voices.map(v => ({ id: v.id, available: !!v.available, engine: v.engine, online: !!v.online })),
      message: available.length > 0
        ? `${available.length}/${voices.length} vozes disponiveis.`
        : 'Nenhuma voz local disponivel.',
    };
  } catch (err) {
    return { ok: false, available: 0, total: 0, voices: [], message: `Falha ao listar vozes: ${err.message}` };
  }
}

function getProviderInfo() {
  const providers = listProviders();
  const available = providers.filter(p => p.available);
  const cloudAvailable = providers.filter(p => p.available && !p.local);
  const localAvailable = providers.filter(p => p.available && p.local);
  return {
    ok: available.length > 0,
    total: providers.length,
    available: available.length,
    cloudAvailable: cloudAvailable.length,
    localAvailable: localAvailable.length,
    mode: getOllamaStatus().mode,
    providers: providers.map(p => ({
      name: p.name,
      tier: p.tier,
      available: !!p.available,
      model: p.model || null,
      health: p.health,
      cooling: p.cooling,
      local: p.local,
      streaming: p.streaming,
    })),
  };
}

function buildIssues({ ollama, providers, memory, voices, tools }) {
  const issues = [];

  if (!memory.ok) issues.push({ level: 'danger', area: 'memoria', message: memory.message });
  if (tools.loaded === 0) issues.push({ level: 'danger', area: 'tools', message: 'Nenhuma tool carregada.' });
  if (!providers.ok) issues.push({ level: 'danger', area: 'llm', message: 'Nenhum provider LLM disponivel.' });
  if (!voices.ok) issues.push({ level: 'warn', area: 'voz', message: voices.message });

  if (!ollama.healthy) {
    if (providers.cloudAvailable > 0 && providers.mode === 'cloud') {
      issues.push({
        level: 'info',
        area: 'ollama',
        message: 'Ollama esta offline, mas o modo nuvem tem providers disponiveis.',
      });
    } else if (providers.cloudAvailable > 0) {
      issues.push({
        level: 'warn',
        area: 'ollama',
        message: 'Ollama esta offline. O Samuel ainda pode usar providers de nuvem.',
      });
    } else {
      issues.push({
        level: 'danger',
        area: 'ollama',
        message: 'Ollama esta offline e nao ha provider de nuvem disponivel.',
      });
    }
  }

  return issues;
}

function overallStatus(issues) {
  if (issues.some(i => i.level === 'danger')) return 'broken';
  if (issues.some(i => i.level === 'warn')) return 'degraded';
  return 'online';
}

function statusText(status) {
  if (status === 'online') return 'online';
  if (status === 'degraded') return 'degradado';
  return 'quebrado';
}

function buildHumanSummary(report) {
  const parts = [];
  parts.push(`Samuel esta ${statusText(report.status)}.`);
  parts.push(`Servidor ativo ha ${Math.round(report.server.uptimeSec)} segundos.`);
  parts.push(`${report.tools.loaded} tools carregadas (${report.tools.native} nativas, ${report.tools.user} do usuario, ${report.tools.pythonSkills} Python skills).`);
  parts.push(`Providers: ${report.providers.available}/${report.providers.total} disponiveis.`);
  parts.push(`Ollama: ${report.ollama.healthy ? 'online' : 'offline'}; modo: ${report.providers.mode}.`);
  parts.push(`Memoria: ${report.memory.ok ? 'ok' : 'atenção'}. Voz: ${report.voices.available}/${report.voices.total}.`);

  const relevantIssues = report.issues.filter(i => i.level !== 'info');
  if (relevantIssues.length) {
    parts.push('Pontos de atencao: ' + relevantIssues.map(i => i.message).join(' '));
  } else if (report.issues.length) {
    parts.push(report.issues.map(i => i.message).join(' '));
  }

  return parts.join(' ');
}

export async function collectSystemDiagnostic({ tools = [] } = {}) {
  const ollama = getOllamaStatus();
  const providers = getProviderInfo();
  const memory = getDbInfo();
  const voices = await getVoiceInfo();
  const toolInfo = {
    loaded: Array.isArray(tools) ? tools.length : 0,
    native: safeCountJs(NATIVE_TOOLS_DIR),
    user: safeCountJs(USER_TOOLS_DIR),
    pythonSkills: safeCountPy(PYTHON_SKILLS_DIR),
  };

  const reportBase = {
    timestamp: Date.now(),
    server: {
      name: process.env.ASSISTANT_NAME || 'Samuel',
      uptimeSec: process.uptime(),
      pid: process.pid,
      node: process.version,
      httpPort: Number(process.env.PORT) || 5070,
      httpsPort: Number(process.env.HTTPS_PORT) || 5443,
    },
    tools: toolInfo,
    ollama,
    providers,
    memory,
    voices,
  };

  const issues = buildIssues(reportBase);
  const status = overallStatus(issues);
  const report = { ...reportBase, status, issues };
  return { ...report, summary: buildHumanSummary(report) };
}
