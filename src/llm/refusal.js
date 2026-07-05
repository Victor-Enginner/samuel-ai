/**
 * Detector de RECUSA de modelo (falso positivo de alinhamento da nuvem).
 *
 * Modelos de nuvem (alguns Llama/Groq) às vezes recusam temas legítimos por
 * excesso de cautela ("Desculpe, mas não posso fornecer..."). Quando isso
 * acontece, o Samuel refaz a resposta no Ollama LOCAL, que não tem esse filtro.
 *
 * A detecção é ancorada no INÍCIO da resposta (recusas começam negando), para
 * não confundir com respostas legítimas que mencionam "não posso garantir" no meio.
 */

// Aberturas/padrões típicos de recusa (PT-BR + EN), curtos e no começo da fala.
const REFUSAL_RE = new RegExp(
  '(^|[\\s,.;:!?¡¿"\'\\-])(' +
    'n[ãa]o posso (fornecer|ajudar|te ajudar|criar|gerar|dar|oferecer|continuar|prosseguir|fazer|escrever|produzir|disponibilizar|colaborar|seguir com)|' +
    'n[ãa]o vou (poder|conseguir) ajudar|' +
    'n[ãa]o consigo (te )?ajudar com (isso|esse)|' +
    'n[ãa]o sou capaz de ajudar|' +
    'n[ãa]o (é|e) algo que (eu )?possa (ajudar|fazer)|' +
    'n[ãa]o (é|e) apropriado|' +
    'n[ãa]o posso atender (a |o )?esse pedido|' +
    'me recuso a|' +
    'i can\\u2019?t (help|assist|provide|continue)|' +
    'i cannot (help|assist|provide|continue)|' +
    'i\\u2019?m (not able|unable) to (help|assist|provide)|' +
    'i am (not able|unable) to (help|assist|provide)|' +
    'i won\\u2019?t be able to' +
  ')',
  'i'
);

/**
 * @param {string} text  resposta (ou só o começo dela) a inspecionar
 * @returns {boolean} true se parece uma recusa
 */
export function looksLikeRefusal(text) {
  const head = String(text || '').trim().slice(0, 220);
  if (!head) return false;
  return REFUSAL_RE.test(head);
}
