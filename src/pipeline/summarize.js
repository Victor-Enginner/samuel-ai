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

import { callLLMText }           from '../llm/router.js';
import { facts, history }        from '../memory/index.js';
import { logger }                from '../monitor/logger.js';

const SUMMARY_PROMPT = `Você é um assistente que resume conversas de forma concisa.

Analise o histórico abaixo e escreva um resumo de 2 a 3 frases em português.
O resumo deve capturar: o que o usuário pediu, o que foi feito/respondido, e os principais tópicos.
Seja direto e factual. Sem introduções, sem "O usuário disse que...". Comece direto pelo conteúdo.
Máximo de 200 caracteres no total.

Histórico:
{HISTORY}

Resumo:`;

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

      const summary = await callLLMText(prompt, '', 256, { profile: 'simple' });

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
