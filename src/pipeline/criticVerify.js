/**
 * Critic Verify — estágio 15 do Kerneo (post-mortem da execução).
 *
 * Confere se a execução deu certo DE VERDADE. Pega o caso clássico: uma ferramenta
 * falhou (retornou erro), mas a resposta gerada diz "Pronto, feito!". Aqui a gente:
 *   1. Analisa os resultados das tools (determinístico, custo zero).
 *   2. Injeta uma instrução de HONESTIDADE no prompt quando há falhas.
 *   3. Reconcilia: se a resposta afirma sucesso mas houve falha, corrige.
 *
 * Vocabulário do paper (Kahneman/ReAct Verify), comportamento simples e auditável.
 */

import { trackEvent } from '../learning/index.js';

// Palavras que indicam que a resposta está afirmando SUCESSO
const SUCCESS_CLAIM = /\b(pronto|feito|conclu[ií]d\w*|abri\w*|executei|fiz|sucesso|consegui\w*|aberto[s]?|adicionei|removi|salvei|criei)\b/i;

// Analisa os resultados das ferramentas (quantas deram certo / falharam)
export function analyzeExecution(toolResults = []) {
  const failed = toolResults.filter(tr => tr?.result?.error || tr?.result?.success === false);
  return {
    verified:    failed.length === 0,
    okCount:     toolResults.length - failed.length,
    failedCount: failed.length,
    failed,
  };
}

// Instrução de honestidade para injetar no prompt de formatação quando há falhas
export function verifyHint(analysis) {
  if (analysis.verified || analysis.failedCount === 0) return '';
  const names = analysis.failed.map(f => f.toolName).filter(Boolean).join(', ');
  return `\n\nVERIFICAÇÃO: ${analysis.failedCount} ferramenta(s) FALHARAM (${names}). Seja HONESTO sobre o que NÃO funcionou — não afirme que deu tudo certo.`;
}

// Reconcilia a resposta com a realidade. Se afirma sucesso mas houve falha, corrige.
export function reconcile(analysis, responseText) {
  trackEvent('verify', { ok: analysis.okCount, failed: analysis.failedCount, verified: analysis.verified });

  if (analysis.verified || !SUCCESS_CLAIM.test(responseText)) return responseText;

  // Resposta otimista demais diante de falhas reais → corrige honestamente
  const names = analysis.failed.map(f => f.toolName).filter(Boolean).join(', ');
  const errs  = analysis.failed
    .map(f => (f.result?.error || f.result?.message || 'erro'))
    .join('; ')
    .slice(0, 160);
  console.log(`  [criticVerify] ⚠ resposta corrigida — ${analysis.failedCount} falha(s): ${names}`);

  return analysis.okCount > 0
    ? `Fiz parte, mas ${analysis.failedCount} não deu certo (${names}): ${errs}`
    : `Não consegui dessa vez. ${names}: ${errs}`;
}
