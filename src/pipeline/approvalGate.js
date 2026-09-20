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
import { jailResolve } from '../tools/native/file_io.js';
import { describeToolCall, approvalRequestMessage } from './approvalLabel.js';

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

// ─── Salto 1 (Auditoria 2026-09-16): Gate REAL ────────────────────────────────
// Pendências de confirmação: sessionId → { plan, toolNames, ts }
// Antes: tools sensíveis eram marcadas como aprovadas ANTES de qualquer "sim".
// Agora: o gate PAUSA o pipeline, salva o plano e aguarda confirmação explícita.
const _pendingApproval = new Map();
const APPROVAL_TTL_MS = 3 * 60 * 1000;

const _AFFIRM = /\b(sim|pode|confirma\w*|isso|manda|vai|claro|com certeza|aham|positivo|ok|beleza|fechou|exato|quero|aprova\w*|autorizo\w*)\b/i;
const _NEGATE = /\b(nao|não|cancela\w*|deixa|para|esquece|negativo|melhor nao|melhor não|cancelar)\b/i;

function wasApprovedInSession(sessionId, toolName) {
  return _sessionApprovals.get(sessionId)?.has(toolName) ?? false;
}

function markApproved(sessionId, toolName) {
  if (!_sessionApprovals.has(sessionId)) _sessionApprovals.set(sessionId, new Set());
  _sessionApprovals.get(sessionId).add(toolName);
}/** Verifica se há aprovação pendente e processa a resposta do usuário (Salto 1). */
export function processApprovalResponse(ctx) {
  const sid = ctx.sessionId || 'default';
  const pending = _pendingApproval.get(sid);
  if (!pending) return null;

  const msg = String(ctx.effectiveMessage || ctx.userMessage || '').trim();
  if (Date.now() - pending.ts > APPROVAL_TTL_MS) {
    _pendingApproval.delete(sid);
    return { action: 'expired' };
  }
  if (_NEGATE.test(msg)) {
    _pendingApproval.delete(sid);
    return { action: 'cancelled' };
  }
  if (_AFFIRM.test(msg)) {
    // Aprovação EXPLÍCITA do usuário → só agora marca como aprovado na sessão
    for (const toolName of pending.toolNames) markApproved(sid, toolName);
    _pendingApproval.delete(sid);
    return { action: 'approved', plan: pending.plan };
  }
  // Resposta ambígua: mantém a pendência
  return { action: 'ambiguous', plan: pending.plan, toolNames: pending.toolNames };
}

export async function approvalGate(ctx) {
  // ── Retomada: há confirmação pendente desta sessão? ──────────────────────────
  const approval = processApprovalResponse(ctx);
  if (approval) {
    if (approval.action === 'approved') {
      console.log(`  [approvalGate] ✅ Confirmado pelo usuário — retomando plano (${approval.plan.length} tool call(s))`);
      return { context: { plan: approval.plan, approvalResumed: true } };
    }
    if (approval.action === 'cancelled') {
      console.log('  [approvalGate] ❌ Cancelado pelo usuário');
      const msg = 'Ok, cancelei a ação.';
      return { stop: true, response: msg, context: { response: msg } };
    }
    if (approval.action === 'expired') {
      const msg = 'A confirmação anterior expirou. Peça de novo o que deseja executar.';
      return { stop: true, response: msg, context: { response: msg } };
    }
    // ambiguous → repete o pedido
    const msg = 'Ainda não entendi. Diga "sim" para executar ou "não" para cancelar.';
    return { stop: true, response: msg, context: { response: msg } };
  }

  if (!ctx.plan || ctx.plan.length === 0) return {};

  const sessionId = ctx.sessionId;

  // Plano retomado após aprovação: as tools já foram marcadas, segue direto
  if (ctx.approvalResumed) return {};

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

  for (const tc of ctx.plan) {
    const _n = tc.function?.name;
    let _a = {};
    try { _a = JSON.parse(tc.function?.arguments || '{}'); } catch { _a = {}; }
    if ((_n === 'file_io' && (_a.path || _a.dest)) || (_n === 'codar' && _a.pasta)) {
      for (const _p of [_a.path, _a.dest, _a.pasta].filter(Boolean)) {
        const _r = jailResolve(_p);
        if (!_r.ok) return { stop: true, response: 'Bloqueado pelo jail: ' + _r.error, context: { blocked: true } };
      }
    }
  }
  if (needsApproval.length > 0) {
    const toolNames = needsApproval.map(tc => tc.function?.name);
    console.log(`  [approvalGate] 🔒 Pausando para aprovação: ${toolNames.join(', ')}`);

    // Salva o plano COMPLETO e aguarda confirmação na próxima mensagem (Salto 1)
    _pendingApproval.set(sessionId, {
      plan: ctx.plan,
      toolNames,
      ts: Date.now(),
    });

    const msg = approvalRequestMessage(needsApproval.map(describeToolCall)); // diz O QUE será feito, não o nome interno da tool
    return {
      stop: true,
      response: msg,
      context: {
        response: msg,
        needsApproval: true,
        pendingTools: toolNames,
      },
    };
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
  _pendingApproval.delete(sessionId);
}
