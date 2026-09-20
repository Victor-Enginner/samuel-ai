/**
 * Resumo Automático de Sessão
 *
 * Quando o WebSocket fecha, lê o histórico completo da sessão,
 * gera um resumo de 2-3 linhas via LLM (perfil 'simple') e salva
 * como fato na memória persistente — alimentando o decaimento temporal.
 *
 * Formato do fato salvo:
 *   key:   "sessao_YYYY-MM-DD_HH-MM"
 *   value: "Usuário pediu X, Samuel fez Y. Tópicos: A, B, C."
 */

import { callLLMText }              from '../llm/router.js';
import { facts, history, sessions } from '../memory/index.js';
import { logger }                   from '../monitor/logger.js';

const SUMMARY_PROMPT = `Você é um assistente que resume conversas de forma concisa.

Analise o histórico abaixo e escreva um resumo de 2 a 3 frases em português.
O resumo deve capturar: o que o usuário pediu, o que foi feito/respondido, e os principais tópicos.
REGRA DE FATOS: registre como FEITO somente o que uma ferramenta confirmou no resultado. Se o assistente afirmou algo (criou, salvou, abriu) sem confirmação, ou se o usuário contestou ("você não criou"), registre como "não confirmado". Nunca transforme uma alegação do assistente em fato.
Seja direto e factual. Sem introduções, sem "O usuário disse que...". Comece direto pelo conteúdo.
Máximo de 200 caracteres no total.

Histórico:
{HISTORY}

Resumo:`;

// ─── Resumo ROLANTE da sessão (memória de trabalho) ──────────────────────────
// As últimas MEMORIA_TRABALHO_MSGS mensagens vão verbatim para o LLM; o que sai
// dessa janela é condensado aqui e injetado no system prompt — a conversa longa
// não "esquece" o começo. Atualizado em background, incremental (funde o resumo
// anterior com o trecho novo), nunca bloqueia a resposta.

export const WORKING_MEMORY_MSGS = Math.max(4, Number(process.env.MEMORIA_TRABALHO_MSGS || 14));

// Só re-resume quando acumular este nº de mensagens novas fora da janela —
// evita uma chamada de LLM a cada turno.
const ROLLING_BATCH_MIN = 6;

const ROLLING_PROMPT = `Você mantém o resumo de uma conversa em andamento entre o usuário e o assistente Samuel.

Funda o RESUMO ANTERIOR com as MENSAGENS NOVAS em um único resumo atualizado, em português.
REGRA DE FATOS: registre como FEITO somente o que uma ferramenta confirmou; alegações do assistente sem confirmação (ou contestadas pelo usuário) entram como "não confirmado".
Preserve: nomes, decisões tomadas, tarefas pedidas/concluídas, preferências ditas, assuntos abertos.
Descarte: saudações, confirmações triviais, repetições.
Escreva em frases diretas e factuais, sem introdução. Máximo de 600 caracteres.

RESUMO ANTERIOR:
{PREV}

MENSAGENS NOVAS:
{CHUNK}

Resumo atualizado:`;

/** Lê o resumo rolante atual da sessão (síncrono, barato). */
export function getRollingSummary(sessionId) {
  try { return sessions.get(sessionId, 'rolling_summary') || null; } catch { return null; }
}

/**
 * Atualiza o resumo rolante em background (fire-and-forget).
 * Chame após cada resposta do pipeline — ele decide sozinho se há material novo.
 */
export function triggerRollingSummary(sessionId) {
  setImmediate(async () => {
    try {
      const count = history.count(sessionId);
      const boundary = count - WORKING_MEMORY_MSGS;  // nº de msgs fora da janela verbatim
      if (boundary <= 0) return;

      const upto = Number(sessions.get(sessionId, 'rolling_upto') || 0);
      if (boundary - upto < ROLLING_BATCH_MIN) return;

      // Mensagens fora da janela e ainda não resumidas
      const fetchN = Math.min(count, 200);
      const all = history.getLast(sessionId, fetchN);
      const startIdx = Math.max(0, all.length - (count - upto));
      const endIdx   = all.length - WORKING_MEMORY_MSGS;
      const chunk = all.slice(startIdx, endIdx)
        .filter(m => m.content && m.content.trim().length > 3);
      if (chunk.length === 0) {
        sessions.set(sessionId, 'rolling_upto', boundary);
        return;
      }

      const prev = sessions.get(sessionId, 'rolling_summary') || '(vazio — começo da conversa)';
      const chunkText = chunk
        .map(m => `${m.role === 'user' ? 'Usuário' : 'Samuel'}: ${String(m.content).slice(0, 300)}`)
        .join('\n');

      const prompt = ROLLING_PROMPT
        .replace('{PREV}', String(prev).slice(0, 800))
        .replace('{CHUNK}', chunkText.slice(0, 4000));

      // Salto 3: tarefa utilitária → profile nano (1.5B local, não acorda 7B/nuvem)
      const summary = await callLLMText(prompt, '', 300, { profile: 'nano' });
      if (!summary || summary.trim().length < 10) return;

      sessions.set(sessionId, 'rolling_summary', summary.trim().slice(0, 700));
      sessions.set(sessionId, 'rolling_upto', boundary);
      logger.info('summarize', `Resumo rolante atualizado (${chunk.length} msgs condensadas)`);
    } catch (err) {
      logger.warn('summarize', `Resumo rolante falhou: ${err.message?.slice(0, 80)}`);
    }
  });
}

/**
 * Gera e persiste resumo da sessão em background (fire-and-forget).
 * Seguro chamar no ws.on('close') — nunca lança erro para fora.
 *
 * @param {string} sessionId
 * @param {number} [minMessages=2] - não resume sessões muito curtas
 */
export function triggerSessionSummary(sessionId, minMessages = 2) {
  setImmediate(async () => {
    try {
      // Lê todo o histórico da sessão
      const msgs = history.getLast(sessionId, 40);

      // Filtra mensagens vazias ou de sistema
      const valid = msgs.filter(m => m.content && m.content.trim().length > 3);

      // Sessões muito curtas não valem a pena resumir
      if (valid.length < minMessages) {
        logger.debug('summarize', `Sessão ${sessionId} muito curta (${valid.length} msg) — ignorada`);
        return;
      }

      // Monta texto do histórico truncado para o prompt
      const historyText = valid
        .map(m => `${m.role === 'user' ? 'Usuário' : 'Samuel'}: ${String(m.content).slice(0, 300)}`)
        .join('\n');

      const prompt = SUMMARY_PROMPT.replace('{HISTORY}', historyText.slice(0, 3000));

      // Salto 3: tarefa utilitária → profile nano (1.5B local, não acorda 7B/nuvem)
      const summary = await callLLMText(prompt, '', 256, { profile: 'nano' });

      if (!summary || summary.trim().length < 10) {
        logger.debug('summarize', `Resumo vazio para sessão ${sessionId}`);
        return;
      }

      const clean = summary.trim().slice(0, 300);

      // Chave única por data+hora para não sobrescrever sessões do mesmo dia
      const now = new Date();
      const pad = (n) => String(n).padStart(2, '0');
      const key = `sessao_${now.getFullYear()}-${pad(now.getMonth()+1)}-${pad(now.getDate())}_${pad(now.getHours())}-${pad(now.getMinutes())}`;

      // Salva com embedding — alimenta busca semântica futura + decaimento temporal
      await facts.setWithEmbedding(key, clean);

      logger.info('summarize', `Sessão ${sessionId} resumida → "${clean.slice(0, 80)}..."`);

    } catch (err) {
      // Silencioso — resumo nunca quebra o servidor
      logger.warn('summarize', `Falha ao resumir sessão ${sessionId}: ${err.message?.slice(0, 80)}`);
    }
  });
}
