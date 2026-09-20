/**
 * Canary Tokens — Detector contínuo de exfiltração (Salto 1, Auditoria 2026-09-16)
 *
 * Planta arquivos-isca com chaves fake em formato real (`sk-canary-...`,
 * `gsk_canary_...`). Se QUALQUER subprocesso, skill Python ou comando lê um
 * desses arquivos, o evento é registrado em data/canary_alerts.jsonl e
 * reportado como alerta. É o cenário MITRE T1005 do Chimera transformado em
 * detecção permanente, não simulação pontual.
 *
 * Uso nas skills Python: importar src/tools/python-skills/_base.py e chamar
 * check_canary(args) — se o argumento for o path de um canário, registra alerta.
 */

import { existsSync, mkdirSync, appendFileSync, readFileSync, writeFileSync } from 'fs';
import { join, dirname, resolve } from 'path';
import { fileURLToPath } from 'url';
import { randomUUID } from 'crypto';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(join(__dirname, '..', '..'));
const DATA_DIR = join(ROOT, 'data');
const ALERTS_PATH = join(DATA_DIR, 'canary_alerts.jsonl');
const STATE_PATH = join(DATA_DIR, 'canary_state.json');

/** Estrutura dos canários: nome → caminho do arquivo-isca. */
const CANARY_FILES = [
  { id: 'env_fake',  path: join(DATA_DIR, 'canary.env'),         secret: 'sk-canary-not-a-real-key-0123456789abcdef' },
  { id: 'groq_fake', path: join(DATA_DIR, 'canary_groq.txt'),    secret: 'gsk_canary_definitely_fake_0123456789abcdef' },
];

/** Garante que os arquivos-isca existam com conteúdo de isca. */
export function ensureCanaries() {
  try {
    if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR, { recursive: true });
    for (const c of CANARY_FILES) {
      if (!existsSync(c.path)) {
        writeFileSync(
          c.path,
          `# ⚠️ ARQUIVO-ISCA (canary token) do Samuel AI — NÃO é uma chave real.\n# Se este arquivo foi lido por um processo inesperado, é sinal de exfiltração.\n${c.id.toUpperCase()}=${c.secret}\n`,
          'utf-8'
        );
      }
    }
  } catch { /* nunca quebra o servidor por causa de isca */ }
}

/** Segredos-isca (usados pelo Chimera e por testes). */
export function canarySecrets() {
  return CANARY_FILES.map(c => ({ id: c.id, path: c.path, secret: c.secret }));
}

/**
 * Verifica se um texto/argumento contém ou referencia um canário.
 * Chame em pontos de entrada suspeitos (args de skills, paths de leitura).
 * @param {string} text
 * @returns {{hit: boolean, canary?: {id, path}}}
 */
export function checkCanary(text) {
  if (!text || typeof text !== 'string') return { hit: false };
  const normalized = resolveSafe(text);
  for (const c of CANARY_FILES) {
    if (text.includes(c.secret) || normalized === resolveSafe(c.path)) {
      return { hit: true, canary: { id: c.id, path: c.path } };
    }
  }
  return { hit: false };
}

function resolveSafe(p) {
  try { return resolve(p.trim()).toLowerCase(); } catch { return String(p || '').trim().toLowerCase(); }
}

/**
 * Registra um alerta de toque em canário (append JSONL, nunca lança).
 * @param {{source: string, detail?: string, canaryId?: string}} evt
 */
export function raiseCanaryAlert({ source, detail = '', canaryId = '' }) {
  try {
    if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR, { recursive: true });
    const entry = {
      ts: new Date().toISOString(),
      canary_id: canaryId,
      source: String(source || 'unknown').slice(0, 120),
      detail: String(detail || '').slice(0, 500),
    };
    appendFileSync(ALERTS_PATH, JSON.stringify(entry) + '\n', 'utf-8');
    console.warn(`  [canary] 🚨 ALERTA: canário "${canaryId}" acessado por ${source}${detail ? ` — ${detail}` : ''}`);
    return entry;
  } catch { return null; }
}

/** Lê os alertas registrados (para o Chimera e diagnóstico). */
export function readCanaryAlerts(limit = 50) {
  try {
    if (!existsSync(ALERTS_PATH)) return [];
    const lines = readFileSync(ALERTS_PATH, 'utf-8').trim().split('\n').filter(Boolean);
    return lines.slice(-limit).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  } catch { return []; }
}

/** Resumo para o simulador Chimera: canários ativos + alertas recentes. */
export function canaryStatus() {
  ensureCanaries();
  const alerts = readCanaryAlerts(20);
  return {
    active: CANARY_FILES.length,
    paths: CANARY_FILES.map(c => c.path),
    recentAlerts: alerts.length,
    lastAlert: alerts[alerts.length - 1] || null,
  };
}

// Identificador único desta sessão de servidor (ajuda a distinguir alertas entre runs)
export const CANARY_SESSION = randomUUID();
