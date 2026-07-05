/**
 * Auditoria leve por execucao do pipeline.
 * Mantem as ultimas execucoes em memoria para diagnostico rapido.
 */

const MAX_RUNS = 80;
const _runs = [];

export function createRunAudit({ sessionId, userMessage }) {
  return {
    id: `run_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    sessionId,
    userMessage: String(userMessage || '').slice(0, 500),
    startedAt: Date.now(),
    finishedAt: null,
    totalMs: null,
    status: 'running',
    stages: [],
    decisions: {},
    toolsUsed: [],
    error: null,
    finalPreview: null,
  };
}

export function recordStage(audit, stage) {
  if (!audit) return;
  audit.stages.push({
    name: stage.name,
    ms: stage.ms,
    skipped: !!stage.skipped,
    reason: stage.reason || null,
    stopped: !!stage.stopped,
    error: stage.error || null,
  });
}

export function finishRunAudit(audit, { ctx, finalResponse }) {
  if (!audit) return null;
  audit.finishedAt = Date.now();
  audit.totalMs = audit.finishedAt - audit.startedAt;
  audit.status = ctx?.error ? 'error' : 'ok';
  audit.error = ctx?.error ? String(ctx.error.message || ctx.error).slice(0, 500) : null;
  audit.finalPreview = String(finalResponse || ctx?.response || '').slice(0, 500);
  audit.toolsUsed = Array.isArray(ctx?.toolsUsed) ? [...ctx.toolsUsed] : [];
  audit.decisions = {
    arbiter: ctx?.arbiterDecision || null,
    intentType: ctx?.intentType || null,
    isSimple: !!ctx?.isSimple,
    regexSimple: !!ctx?.regexSimple,
    queryRewritten: !!ctx?.queryRewritten,
    effectiveMessage: ctx?.effectiveMessage !== ctx?.userMessage ? ctx?.effectiveMessage : null,
    fromCache: !!ctx?.fromCache,
    needsApproval: !!ctx?.needsApproval,
    verified: ctx?.verified ?? null,
  };

  _runs.push(audit);
  while (_runs.length > MAX_RUNS) _runs.shift();
  return audit;
}

export function listRunAudits({ sessionId = null, limit = 20 } = {}) {
  let items = _runs;
  if (sessionId) items = items.filter(r => r.sessionId === sessionId);
  return items.slice(-limit).reverse();
}

export function getRunAudit(id) {
  return _runs.find(r => r.id === id) || null;
}

export function getLatestRunAudit(sessionId = null) {
  const list = listRunAudits({ sessionId, limit: 1 });
  return list[0] || null;
}

export function summarizeRunAudit(run) {
  if (!run) return 'Nenhuma execução auditada ainda.';
  const stopped = run.stages.find(s => s.stopped);
  const slowest = [...run.stages].filter(s => !s.skipped).sort((a, b) => b.ms - a.ms)[0];
  const parts = [];
  parts.push(`Execução ${run.status} em ${run.totalMs ?? 0}ms.`);
  if (run.decisions?.arbiter) {
    parts.push(`Arbiter: ${run.decisions.arbiter.route}/${run.decisions.arbiter.source}, intenção ${run.decisions.intentType || 'n/a'}.`);
  }
  if (run.decisions?.queryRewritten) {
    parts.push(`Mensagem reescrita para: ${run.decisions.effectiveMessage}.`);
  }
  if (stopped) parts.push(`Parou em ${stopped.name}.`);
  if (slowest) parts.push(`Estágio mais lento: ${slowest.name} (${slowest.ms}ms).`);
  if (run.toolsUsed?.length) parts.push(`Tools usadas: ${run.toolsUsed.join(', ')}.`);
  if (run.error) parts.push(`Erro: ${run.error}.`);
  return parts.join(' ');
}
