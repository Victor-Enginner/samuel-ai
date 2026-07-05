/**
 * Snapshot da memoria de trabalho de uma sessao.
 * Usado por rota, tool e testes para tornar a Sprint 2 observavel.
 */

import { history, sessions } from '../memory/index.js';
import { getRollingSummary, WORKING_MEMORY_MSGS } from '../pipeline/summarize.js';

const SESSION_RE = /^s_[a-zA-Z0-9_-]{6,80}$/;

export function isValidSessionId(sessionId) {
  return SESSION_RE.test(String(sessionId || '').trim());
}

export function getWorkingMemorySnapshot(sessionId, { includeMessages = true } = {}) {
  const id = String(sessionId || '').trim();
  if (!isValidSessionId(id)) {
    return { ok: false, error: 'sessionId invalido.' };
  }

  const totalMessages = history.count(id);
  const recentMessages = history.getLast(id, WORKING_MEMORY_MSGS);
  const rollingSummary = getRollingSummary(id);
  const rollingUpto = Number(sessions.get(id, 'rolling_upto') || 0);

  return {
    ok: true,
    sessionId: id,
    workingMemoryLimit: WORKING_MEMORY_MSGS,
    totalMessages,
    recentCount: recentMessages.length,
    summarizedUntil: rollingUpto,
    hasRollingSummary: !!rollingSummary,
    rollingSummary: rollingSummary || null,
    recentMessages: includeMessages
      ? recentMessages.map(m => ({
          role: m.role,
          content: String(m.content || '').slice(0, 600),
        }))
      : undefined,
    message: buildMemoryMessage({ totalMessages, recentMessages, rollingSummary }),
  };
}

function buildMemoryMessage({ totalMessages, recentMessages, rollingSummary }) {
  if (totalMessages === 0) {
    return 'Esta sessao ainda nao tem mensagens salvas.';
  }

  const parts = [];
  parts.push(`Tenho ${totalMessages} mensagem(ns) salvas nesta sessao.`);
  parts.push(`Estou mantendo ${recentMessages.length} mensagem(ns) recentes na memoria de trabalho.`);
  if (rollingSummary) {
    parts.push('Tambem tenho um resumo rolante da parte mais antiga da conversa.');
  } else {
    parts.push('Ainda nao precisei criar resumo rolante; a conversa cabe na janela recente.');
  }
  return parts.join(' ');
}
