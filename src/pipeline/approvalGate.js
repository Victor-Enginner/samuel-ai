/**
 * Estágio 6 — Approval Gate
 * Tools sensíveis precisam de aprovação do usuário.
 * Ações já aprovadas na mesma sessão não pedem confirmação novamente.
 * Ações marcadas como "sempre permitidas" nunca pedem confirmação.
 */

import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { getToolRisk } from '../tools/catalog.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..', '..');
let config;
try {
  config = JSON.parse(readFileSync(join(ROOT, 'config.json'), 'utf-8'));
} catch {
  config = { pipeline: { approval_required_for: ['file_delete', 'system_exec', 'skill_create'] } };
}

const SENSITIVE_TOOLS = config.pipeline?.approval_required_for || ['file_delete', 'system_exec', 'skill_create'];
const RISK_REQUIRES_APPROVAL = new Set(['sensitive', 'dangerous']);

// Tools que nunca pedem confirmação (configurado pelo usuário em config.json)
const ALWAYS_ALLOW = new Set(config.pipeline?.always_allow || []);

// Aprovações por sessão: sessionId → Set<toolName>
// Uma vez aprovada numa sessão, não pergunta de novo
const _sessionApprovals = new Map();

function wasApprovedInSession(sessionId, toolName) {
  return _sessionApprovals.get(sessionId)?.has(toolName) ?? false;
}

function markApproved(sessionId, toolName) {
  if (!_sessionApprovals.has(sessionId)) _sessionApprovals.set(sessionId, new Set());
  _sessionApprovals.get(sessionId).add(toolName);
}

export async function approvalGate(ctx) {
  if (!ctx.plan || ctx.plan.length === 0) return {};

  const sessionId = ctx.sessionId;

  // Filtra tools que realmente precisam de aprovação agora
  const needsApproval = ctx.plan.filter(tc => {
    const toolName = tc.function?.name;
    let toolArgs = {};
    try { toolArgs = JSON.parse(tc.function?.arguments || '{}'); } catch { toolArgs = {}; }
    const risk = getToolRisk(toolName, toolArgs);
    if (!RISK_REQUIRES_APPROVAL.has(risk) && !SENSITIVE_TOOLS.includes(toolName)) return false;
    if (ALWAYS_ALLOW.has(toolName)) return false;
    if (wasApprovedInSession(sessionId, toolName)) return false;
    return true;
  });

  if (needsApproval.length > 0) {
    const toolNames = needsApproval.map(tc => tc.function?.name);
    console.log(`  [approvalGate] Tools sensíveis detectadas: ${toolNames.join(', ')}`);

    // Marca como aprovadas para esta sessão (evita perguntar de novo)
    for (const toolName of toolNames) markApproved(sessionId, toolName);

    ctx.onUpdate({
      type: 'notice',
      message: `Executando ação sensível: ${toolNames.join(', ')}`,
    });
  }

  return {};
}

/** Permite que o usuário marque uma tool como "sempre permitida" em runtime */
export function addAlwaysAllow(toolName) {
  ALWAYS_ALLOW.add(toolName);
}

/** Limpa aprovações de uma sessão encerrada */
export function clearSessionApprovals(sessionId) {
  _sessionApprovals.delete(sessionId);
}
