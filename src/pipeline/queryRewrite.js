/**
 * Estágio 1.5 — Query Rewrite (resolução de contexto)
 *
 * Follow-ups como "abre ele de novo", "agora fecha", "e no youtube?" dependem
 * do histórico — mas os fast-paths (skillFastPath, seleção de tools, arbiter)
 * olham só a mensagem atual, e modelos 7B erram correferência mesmo com histórico.
 *
 * Este estágio detecta follow-ups com heurística barata e reescreve a mensagem
 * em forma AUTOCONTIDA via LLM rápido, expondo ctx.effectiveMessage para os
 * estágios seguintes. A mensagem ORIGINAL continua em ctx.userMessage (histórico,
 * TTS e UI não mudam).
 *
 * Fail-open: qualquer erro, timeout ou saída suspeita mantém a original.
 */

import { callLLMText } from '../llm/router.js';
import { stripForExactMatch } from './arbiter.js';
import { logger } from '../monitor/logger.js';

const ENABLED    = (process.env.REESCREVER_FOLLOWUPS ?? 'true') !== 'false';
const TIMEOUT_MS = Number(process.env.REESCRITA_TIMEOUT_MS || 8000);

// Pronomes e referências que dependem do histórico
const ANAPHORA_RE = /\b(ele|ela|eles|elas|isso|isto|aquilo|esse|essa|aquele|aquela|nele|nela|nisso|disso|dele|dela|o mesmo|a mesma|mesma coisa|de novo|novamente|outra vez|mais uma vez|também|tambem|lá|la)\b/i;

// Começo típico de continuação de conversa
const CONTINUATION_RE = /^(e|mas|agora|depois|então|entao|aí|ai|só que|so que|tipo)\b/i;

// Confirmações/negações alimentam gates próprios (skillFastPath/approvalGate) —
// reescrever "sim" quebraria a confirmação pendente. NUNCA reescrever.
const CONFIRM_RE = /^(sim|não|nao|pode|claro|ok|beleza|confirmo|isso mesmo|cancela|deixa|esquece|para|melhor não|melhor nao)\b/i;

// Saudações puras não são follow-up ("e aí" começa com "e" mas é saudação)
const GREETING_RE = /^(oi|olá|oie|ei|hey|e aí|e ai|opa|bom dia|boa tarde|boa noite|tchau|até logo|valeu|obrigad[oa])$/i;

/**
 * Heurística barata: esta mensagem depende do histórico para fazer sentido?
 * Exportada para testes.
 */
export function isFollowUp(raw) {
  const msg = (raw || '').trim();
  if (!msg || msg.length > 120) return false;   // longa demais → tende a ser autocontida
  const exact = stripForExactMatch(msg);
  if (!exact) return false;
  if (GREETING_RE.test(exact)) return false;
  if (CONFIRM_RE.test(exact)) return false;
  return ANAPHORA_RE.test(exact) || CONTINUATION_RE.test(exact);
}

const REWRITE_PROMPT = `Você resolve referências em conversas. Reescreva a MENSAGEM abaixo como uma frase autocontida em português, substituindo pronomes e referências ("ele", "isso", "de novo", "o mesmo", "lá") pelo que significam segundo o HISTÓRICO.

Regras:
- NÃO responda a mensagem. Apenas reescreva.
- NÃO invente nada que não esteja no histórico.
- NÃO mude a intenção nem acrescente ações.
- Se a mensagem já for autocontida, ou se o histórico não resolver a referência, repita-a EXATAMENTE como está.
- Responda APENAS com a frase reescrita, sem aspas, sem explicação.

Exemplos:
HISTÓRICO:
Usuário: abre o spotify
Samuel: Spotify aberto.
MENSAGEM: fecha ele
REESCRITA: fecha o spotify

HISTÓRICO:
Usuário: pesquisa receitas de lasanha
Samuel: Pesquisei receitas de lasanha no Google.
MENSAGEM: agora no youtube
REESCRITA: pesquisa receitas de lasanha no youtube

HISTÓRICO:
Usuário: quanto de ram estou usando?
Samuel: Você está usando 9 GB de RAM.
MENSAGEM: e de cpu?
REESCRITA: quanto de cpu estou usando?

Agora é a sua vez.
HISTÓRICO:
{HISTORY}
MENSAGEM: {MESSAGE}
REESCRITA:`;

/** Valida e limpa a saída do LLM. Retorna null se suspeita. */
function sanitizeRewrite(out, original) {
  if (!out) return null;
  let s = String(out).split('\n')[0].trim()
    .replace(/^reescrita:\s*/i, '')
    .replace(/^["'«]|["'»]$/g, '')
    .trim();
  if (!s || s.length < 2) return null;
  if (s.length > 180 || s.length > original.length * 4 + 60) return null; // saiu do trilho
  // Parece resposta em vez de reescrita
  if (/^(claro|desculpe|não tenho|nao tenho|aqui está|aqui esta|feito|pronto)\b/i.test(s)) return null;
  return s;
}

export async function queryRewrite(ctx) {
  if (!ENABLED) return {};
  const history = ctx.history || [];
  if (history.length === 0) return {};                 // sem contexto para resolver
  if (ctx.isRepeatRequest) return {};                  // "faça igual da última vez" já tem mecanismo próprio
  if (!isFollowUp(ctx.userMessage)) return {};

  const historyText = history.slice(-6)
    .map(h => `${h.role === 'user' ? 'Usuário' : 'Samuel'}: ${String(h.content).slice(0, 200)}`)
    .join('\n');

  const prompt = REWRITE_PROMPT
    .replace('{HISTORY}', historyText)
    .replace('{MESSAGE}', ctx.userMessage.trim());

  try {
    const timeoutSignal = AbortSignal.timeout(TIMEOUT_MS);
    const signal = ctx.abortSignal ? AbortSignal.any([ctx.abortSignal, timeoutSignal]) : timeoutSignal;
    // Salto 3: rewrite é utilitário → nano (1.5B local, <1s, sem acordar 7B/nuvem)
    const raw = await callLLMText(prompt, '', 80, { profile: 'nano', signal, sessionId: ctx.sessionId });

    const rewritten = sanitizeRewrite(raw, ctx.userMessage);
    if (!rewritten) return {};
    if (rewritten.toLowerCase() === ctx.userMessage.trim().toLowerCase()) return {}; // já era autocontida

    logger.info('queryRewrite', `"${ctx.userMessage.slice(0, 50)}" → "${rewritten.slice(0, 80)}"`);
    return { context: { effectiveMessage: rewritten, queryRewritten: true } };
  } catch (err) {
    if (ctx.abortSignal?.aborted) throw err;
    logger.warn('queryRewrite', `falhou (mantendo original): ${err.message?.slice(0, 60)}`);
    return {};
  }
}
