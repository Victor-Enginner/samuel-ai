/**
 * Pipeline de 8 Estágios — Orquestrador principal
 * Cada estágio é independente e retorna { continue, result?, context? }
 */

import { arbiter } from './arbiter.js';
import { queryRewrite } from './queryRewrite.js';
import { reflex } from './reflex.js';
import { skillFastPath } from './skillFastPath.js';
import { agentIntegration } from './agentIntegration.js';
import { planGeneration } from './planGeneration.js';
import { selfCritique } from './selfCritique.js';
import { approvalGate, processApprovalResponse } from './approvalGate.js';
import { execution } from './execution.js';
import { finalize } from './finalize.js';
import { memory, facts, history as historyStore } from '../memory/index.js';

// Histórico de últimos comandos por sessão (para "faça igual da última vez")
const _lastCommands = new Map(); // sessionId → { userMessage, plan, toolsUsed }
const MAX_LAST_CMDS = Number(process.env.LEMBRAR_ULTIMOS_COMANDOS || 10);

const REPEAT_PATTERNS = /\b(fa[cç][ao] igual|repita|repetir|mesmo comando|mesma coisa|de novo|novamente o (mesmo|último|mesmo último)|igual da (última|ultima) vez)\b/i;
import { triggerReflection } from './reflect.js';
import { emotionDetect } from './emotionDetect.js';
import { trackEvent, detectRepetitivePatterns, markPatternSuggested } from '../learning/index.js';
import { logger }                from '../monitor/logger.js';
import { responseCacheStage, writeCache } from './responseCache.js';
import { semanticAdd, semanticSearch }   from '../memory/semantic.js';
import { getRollingSummary, triggerRollingSummary, WORKING_MEMORY_MSGS } from './summarize.js';
import { createRunAudit, finishRunAudit, recordStage } from '../system/runAudit.js';
import { buildModeContext, filterToolsForMode, getSessionMode } from '../system/operationModes.js';
import { cacheMediaFromUrl, saveMediaDataUri } from '../media/store.js';

const STAGES = [
  { name: 'emotionDetect',  fn: emotionDetect },
  // Reescreve follow-ups ("abre ele de novo") em forma autocontida ANTES da
  // classificação — arbiter, cache, skillFastPath e tools usam ctx.effectiveMessage
  { name: 'queryRewrite',   fn: queryRewrite },
  { name: 'arbiter',        fn: arbiter },
  { name: 'reflex',         fn: reflex },
  // Estágio de integração com agentes externos - detecta e executa pedidos de multi-agentes
  { name: 'agentIntegration', fn: agentIntegration },
  { name: 'responseCache',  fn: responseCacheStage },
  { name: 'skillFastPath',  fn: skillFastPath },
  // Os três estágios abaixo são pulados automaticamente para mensagens simples
  { name: 'planGeneration', fn: planGeneration,  skipIfSimple: true },
  { name: 'selfCritique',   fn: selfCritique,    skipIfSimple: true },
  { name: 'approvalGate',   fn: approvalGate,    skipIfSimple: true },
  { name: 'execution',      fn: execution },
  { name: 'finalize',       fn: finalize },
];

// Estágios que podem ser pulados por configuração externa (SAMUEL_SKIP_STAGES=selfCritique,approvalGate)
const FORCE_SKIP = new Set(
  (process.env.SAMUEL_SKIP_STAGES || '').split(',').map(s => s.trim()).filter(Boolean)
);

/**
 * Executa o pipeline completo para uma mensagem do usuário
 * @param {Object} input
 * @param {string} input.userMessage - Mensagem do usuário
 * @param {string} input.sessionId  - ID da sessão atual
 * @param {Array}  input.tools      - Tools disponíveis
 * @param {Function} input.onUpdate - Callback para atualizações em tempo real
 */
export async function runPipeline({ userMessage, sessionId, tools, voice, inputSource = 'text', onUpdate, onStreamToken, isCancelled, abortSignal }) {
  const audit = createRunAudit({ sessionId, userMessage });
  // Lê o histórico ANTES de salvar a mensagem atual — o planGeneration anexa
  // ctx.userMessage por conta própria; salvar antes duplicava a mensagem no prompt.
  const sessionHistory = memory.getHistory(sessionId, WORKING_MEMORY_MSGS);
  memory.addMessage(sessionId, 'user', userMessage);

  // ── Salto 1 (Auditoria 2026-09-16): retomada de aprovação pendente ─────────
  // Se há um plano aguardando "sim/não", a mensagem do usuário é processada AQUI,
  // antes de reflex/cache/fastpath (que capturariam um "sim" solto) e antes do LLM.
  const approvalCheck = processApprovalResponse({ sessionId, effectiveMessage: userMessage, userMessage });
  if (approvalCheck && approvalCheck.action !== 'approved') {
    const map = {
      cancelled: 'Ok, cancelei a ação.',
      expired: 'A confirmação anterior expirou. Peça de novo o que deseja executar.',
      ambiguous: 'Não entendi. Diga "sim" para aprovar a ação pendente ou "não" para cancelar.',
    };
    const msg = map[approvalCheck.action];
    if (msg) return { message: msg, toolsUsed: [] };
  }

  // Resumo rolante: o que já saiu da janela verbatim, condensado (memória de trabalho)
  const sessionSummary = getRollingSummary(sessionId);

  // ── Cross-session memory injection ───────────────────────────────────────
  // Tudo que o Samuel já aprendeu sobre o usuário em sessões anteriores
  const knownFacts = facts.list();

  // Últimas mensagens de OUTRAS sessões (contexto cross-session)
  const recentCrossSession = historyStore.getRecent(10)
    .filter(h => h.session_id !== sessionId);

  // Último(s) comando(s) desta sessão — injetado quando usuário pede para repetir
  const sessionCmds = _lastCommands.get(sessionId) || [];
  const lastCommand = sessionCmds[sessionCmds.length - 1] || null;
  const isRepeatRequest = REPEAT_PATTERNS.test(userMessage.trim());
  const operationMode = getSessionMode(sessionId);
  const modeTools = filterToolsForMode(tools, operationMode);

  // Contexto compartilhado entre os estágios
  const ctx = {
    userMessage,
    // Versão autocontida da mensagem (queryRewrite pode substituir). Estágios de
    // roteamento/execução leem esta; histórico, TTS e UI usam a original.
    effectiveMessage: userMessage,
    sessionId,
    tools: modeTools,
    allTools: tools,
    operationMode,
    modeContext: buildModeContext(operationMode),
    voice: voice || 'jarvis',
    // Origem do input: 'voice' (duplex/VAD) → respostas curtas e faláveis no system prompt
    inputSource,
    onUpdate: onUpdate || (() => {}),
    onStreamToken: onStreamToken || null,
    // Barge-in: estágios de streaming checam isto e abortam a geração
    isCancelled: isCancelled || (() => false),
    // Salto 1: retomada de plano aprovado — pula direto para execução
    __resumeFrom: approvalCheck?.action === 'approved' ? 'execution' : null,
    approvalResumed: approvalCheck?.action === 'approved' || false,
    plan: approvalCheck?.action === 'approved' ? approvalCheck.plan : null,
    abortSignal: abortSignal || null,
    // Histórico desta sessão (sem a mensagem atual)
    history: sessionHistory,
    // Resumo rolante da conversa mais antiga desta sessão (null no começo)
    sessionSummary,
    // Memória cross-session injetada
    knownFacts,
    recentCrossSession,
    // Último comando executado nesta sessão (para "faça igual da última vez")
    lastCommand,
    isRepeatRequest,
    // Resultado final (preenchido pelos estágios)
    response: null,
    toolsUsed: [],
    // Flags de controle
    isSimple: false,       // Arbiter decidiu: pergunta simples
    regexSimple: false,    // Arbiter: simples por match EXATO (cache só usa estes)
    needsApproval: false,  // ApprovalGate: requer aprovação humana
    error: null,           // Erro capturado
  };

  // Executa cada estágio em sequência
  const pipelineStart = Date.now();
  // Salto 1: na retomada de aprovação, pula os estágios anteriores à execução
  let resumeHit = !ctx.__resumeFrom;
  for (const stage of STAGES) {
    if (!resumeHit) {
      if (stage.name !== ctx.__resumeFrom) {
        recordStage(audit, { name: stage.name, ms: 0, skipped: true, reason: 'approval_resume' });
        continue;
      }
      resumeHit = true;
    }
    if (ctx.isCancelled() || ctx.abortSignal?.aborted) {
      ctx.cancelled = true;
      break;
    }
    // Skip explícito: estágios pesados pulados se for mensagem simples OU configurados em SAMUEL_SKIP_STAGES
    if (FORCE_SKIP.has(stage.name)) {
      logger.debug(stage.name, `⏭ pulado (SAMUEL_SKIP_STAGES)`);
      recordStage(audit, { name: stage.name, ms: 0, skipped: true, reason: 'SAMUEL_SKIP_STAGES' });
      continue;
    }
    if (stage.skipIfSimple && ctx.isSimple && !ctx.isRepeatRequest) {
      logger.debug(stage.name, `⏭ pulado (isSimple=true)`);
      recordStage(audit, { name: stage.name, ms: 0, skipped: true, reason: 'isSimple=true' });
      continue;
    }

    const start = Date.now();
    try {
      const result = await stage.fn(ctx);
      const ms = Date.now() - start;
      logger.info(stage.name, `✓ ${ms}ms`);
      trackEvent('stage_timing', { stage: stage.name, ms });

      if (result?.context) {
        Object.assign(ctx, result.context);
      }

      if (result?.stop) {
        ctx.response = result.response || ctx.response;
        recordStage(audit, { name: stage.name, ms, stopped: true });
        break;
      }

      recordStage(audit, { name: stage.name, ms });
    } catch (err) {
      if (ctx.isCancelled() || ctx.abortSignal?.aborted || err?.name === 'AbortError' || err?.code === 'ABORT_ERR') {
        ctx.cancelled = true;
        recordStage(audit, { name: stage.name, ms: Date.now() - start, stopped: true, reason: 'cancelled' });
        break;
      }
      logger.error(stage.name, `✗ Erro: ${err.message}`);
      trackEvent('error', { stage: stage.name, message: err.message });
      ctx.error = err;
      recordStage(audit, { name: stage.name, ms: Date.now() - start, error: err.message, stopped: true });
      break;
    }
  }
  trackEvent('pipeline_run', { ms: Date.now() - pipelineStart, emotion: ctx.emotion || 'neutral' });

  if (ctx.cancelled) {
    finishRunAudit(audit, { ctx, finalResponse: '' });
    return { message: '', toolsUsed: [], cancelled: true };
  }

  // Verifica padrões repetitivos em background — não bloqueia a resposta
  setImmediate(() => {
    try {
      const patterns = detectRepetitivePatterns();
      if (patterns.length > 0) {
        const top = patterns[0];
        markPatternSuggested(top.pattern);
        ctx.onUpdate({
          type:    'skill_suggestion',
          message: `Notei que você usa "${top.tools.join(' + ')}" ${top.count}x. Quer que eu crie uma skill automática para isso?`,
          pattern: top.pattern,
          tools:   top.tools,
          count:   top.count,
        });
        logger.info('learning', `Padrão detectado: ${top.pattern} (${top.count}x)`);
      }
    } catch { /* silencia — não afeta a resposta */ }
  });

  // Remove markdown e emojis da resposta final (UI e TTS limpas)
  const raw = ctx.response || 'Desculpe, não consegui processar sua mensagem.';
  const finalResponse = raw
    // emojis
    .replace(/[\u{1F000}-\u{1FFFF}]/gu, '')
    .replace(/[\u{2600}-\u{27BF}]/gu,   '')
    .replace(/[\u{FE00}-\u{FEFF}]/gu,   '')
    // markdown
    .replace(/\*\*(.+?)\*\*/g,      '$1')
    .replace(/\*(.+?)\*/g,          '$1')
    .replace(/#{1,6}\s+/g,          '')
    .replace(/`{1,3}[\s\S]*?`{1,3}/g, '')
    .replace(/\[(.+?)\]\(.+?\)/g,   '$1')
    // listas numeradas → frases normais
    .replace(/^\s*\d+\.\s+/gm,      '')
    .replace(/^\s*[-*+]\s+/gm,      '')
    // espaço extra
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  memory.addMessage(sessionId, 'assistant', finalResponse);

  // Reflexão cognitiva em background — aprende fatos e gera título de sessão
  triggerReflection(userMessage, finalResponse, sessionId);

  // Resumo rolante em background — condensa o que saiu da janela de memória de trabalho
  triggerRollingSummary(sessionId);

  // Indexação semântica em background — busca por significado em conversas futuras
  setImmediate(() => {
    const docId = `conv_${sessionId}_${Date.now()}`;
    const text  = `Usuário: ${userMessage}\nSamuel: ${finalResponse}`;
    semanticAdd('conversations', docId, text, { session_id: sessionId, ts: Date.now() })
      .catch(() => {});
  });

  // Salva último comando com tools para suportar "faça igual da última vez"
  if (ctx.toolsUsed && ctx.toolsUsed.length > 0 && !ctx.error) {
    const cmds = _lastCommands.get(sessionId) || [];
    cmds.push({ userMessage, plan: ctx.plan, toolsUsed: ctx.toolsUsed, ts: Date.now() });
    if (cmds.length > MAX_LAST_CMDS) cmds.shift();
    _lastCommands.set(sessionId, cmds);
  }

  // Escreve no cache se: simples por match EXATO + sem tools + sem erro + não veio do cache.
  // Mensagens marcadas simples por embedding podem depender de contexto — nunca cacheia.
  if (ctx.regexSimple && !ctx.error && ctx.toolsUsed.length === 0 && !ctx.fromCache) {
    setImmediate(() => writeCache(ctx.effectiveMessage || userMessage, finalResponse));
  }

  const finishedAudit = finishRunAudit(audit, { ctx, finalResponse });
  if (finishedAudit) logger.debug('audit', `run ${finishedAudit.id} ${finishedAudit.status} ${finishedAudit.totalMs}ms`);

  // Mídia gerada por ferramentas. Mantém `images` por compatibilidade e expõe
  // um contrato único para imagem e vídeo na interface.
  // URLs externas e data URIs são normalizadas para o store local (/media/:hash.ext)
  // para que o chat renderize a mídia em tempo real e ela continue funcionando
  // depois (arquivos externos expiram; o CSP bloqueia hotlink aleatório).
  const media = [];
  for (const entry of ctx.toolResults || []) {
    const result = entry?.result;
    if (!result) continue;
    const imageUrls = Array.isArray(result.images) ? result.images : (result.imageUrl ? [result.imageUrl] : []);
    for (const url of imageUrls) {
      const local = await (String(url || '').startsWith('data:')
        ? saveMediaDataUri(url)
        : cacheMediaFromUrl(url));
      media.push({ type: 'image', url: local?.url || url, provider: result.provider || null });
    }
    if (result.videoUrl) {
      const local = await cacheMediaFromUrl(result.videoUrl);
      media.push({ type: 'video', url: local?.url || result.videoUrl, provider: result.provider || null });
    }
  }
  const uniqueMedia = media.filter((item, index, items) =>
    typeof item.url === 'string' && items.findIndex(other => other.type === item.type && other.url === item.url) === index
  );
  const images = uniqueMedia.filter(item => item.type === 'image').map(item => item.url);
  const videos = uniqueMedia.filter(item => item.type === 'video').map(item => item.url);

  return {
    message: finalResponse,
    toolsUsed: ctx.toolsUsed,
    media: uniqueMedia.length > 0 ? uniqueMedia : undefined,
    images: images.length > 0 ? images : undefined,
    videos: videos.length > 0 ? videos : undefined,
  };
}
