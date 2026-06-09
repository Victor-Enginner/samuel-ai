/**
 * Pipeline de 8 Estágios — Orquestrador principal
 * Cada estágio é independente e retorna { continue, result?, context? }
 */

import { arbiter } from './arbiter.js';
import { reflex } from './reflex.js';
import { skillFastPath } from './skillFastPath.js';
import { planGeneration } from './planGeneration.js';
import { selfCritique } from './selfCritique.js';
import { approvalGate } from './approvalGate.js';
import { execution } from './execution.js';
import { finalize } from './finalize.js';
import { memory, facts, history as historyStore } from '../memory/index.js';
import { triggerReflection } from './reflect.js';
import { emotionDetect } from './emotionDetect.js';
import { trackEvent, detectRepetitivePatterns, markPatternSuggested } from '../learning/index.js';
import { logger }                from '../monitor/logger.js';
import { responseCacheStage, writeCache } from './responseCache.js';

const STAGES = [
  { name: 'emotionDetect',  fn: emotionDetect },
  { name: 'arbiter',        fn: arbiter },
  { name: 'reflex',         fn: reflex },
  { name: 'responseCache',  fn: responseCacheStage },
  { name: 'skillFastPath',  fn: skillFastPath },
  { name: 'planGeneration',fn: planGeneration },
  { name: 'selfCritique',  fn: selfCritique },
  { name: 'approvalGate',  fn: approvalGate },
  { name: 'execution',     fn: execution },
  { name: 'finalize',      fn: finalize },
];

/**
 * Executa o pipeline completo para uma mensagem do usuário
 * @param {Object} input
 * @param {string} input.userMessage - Mensagem do usuário
 * @param {string} input.sessionId  - ID da sessão atual
 * @param {Array}  input.tools      - Tools disponíveis
 * @param {Function} input.onUpdate - Callback para atualizações em tempo real
 */
export async function runPipeline({ userMessage, sessionId, tools, voice, onUpdate, onStreamToken }) {
  // Salva mensagem do usuário no histórico
  memory.addMessage(sessionId, 'user', userMessage);

  // ── Cross-session memory injection ───────────────────────────────────────
  // Tudo que o Samuel já aprendeu sobre o usuário em sessões anteriores
  const knownFacts = facts.list();

  // Últimas mensagens de OUTRAS sessões (contexto cross-session)
  const recentCrossSession = historyStore.getRecent(10)
    .filter(h => h.session_id !== sessionId);

  // Contexto compartilhado entre os estágios
  const ctx = {
    userMessage,
    sessionId,
    tools,
    voice: voice || 'jarvis',
    onUpdate: onUpdate || (() => {}),
    onStreamToken: onStreamToken || null,
    // Histórico desta sessão
    history: memory.getHistory(sessionId, 10),
    // Memória cross-session injetada
    knownFacts,
    recentCrossSession,
    // Resultado final (preenchido pelos estágios)
    response: null,
    toolsUsed: [],
    // Flags de controle
    isSimple: false,       // Arbiter decidiu: pergunta simples
    needsApproval: false,  // ApprovalGate: requer aprovação humana
    plan: null,            // Plano gerado
    error: null,           // Erro capturado
  };

  // Executa cada estágio em sequência
  const pipelineStart = Date.now();
  for (const stage of STAGES) {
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
        break;
      }
    } catch (err) {
      logger.error(stage.name, `✗ Erro: ${err.message}`);
      trackEvent('error', { stage: stage.name, message: err.message });
      ctx.error = err;
      break;
    }
  }
  trackEvent('pipeline_run', { ms: Date.now() - pipelineStart, emotion: ctx.emotion || 'neutral' });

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

  // Reflexão cognitiva em background — aprende fatos permanentes desta troca
  triggerReflection(userMessage, finalResponse);

  // Escreve no cache se: pergunta simples + sem tools usadas + sem erro + não veio do cache
  if (ctx.isSimple && !ctx.error && ctx.toolsUsed.length === 0 && !ctx.fromCache) {
    setImmediate(() => writeCache(userMessage, finalResponse));
  }

  return {
    message: finalResponse,
    toolsUsed: ctx.toolsUsed,
  };
}
