/**
 * Estágio 0.5 — Detecção de Emoção e Contexto
 * Analisa o tom da mensagem para adaptar a resposta dinamicamente.
 * Custo zero — apenas regex e keywords, sem chamada LLM.
 */

const EMOTION_PATTERNS = {
  frustrated: [
    /\b(não (funciona|funcionou|tá funcionando)|isso de novo|que saco|que raiva|que merda|droga|caramba|absurdo|ridículo)\b/i,
    /!{2,}/,
    /\b(já tentei|tentei tudo|não adianta|impossível|inacreditável)\b/i,
    /\b(de novo|outra vez|sempre (dá|acontece) isso)\b/i,
  ],
  urgent: [
    /\b(urgente|rápido|agora|imediatamente|preciso (agora|já)|corre|depressa|logo)\b/i,
    /\b(prazo|deadline|entrega|vence hoje|amanhã cedo|hoje ainda)\b/i,
  ],
  confused: [
    /\b(não entendi|não entendo|como assim|me explica|o que (é|significa|quer dizer)|estou confuso|tô perdido)\b/i,
    /\b(por que isso|não faz sentido|qual a diferença|não sei como)\b/i,
  ],
  happy: [
    /\b(ótimo|excelente|perfeito|maravilhoso|incrível|demais|muito bom|show|top|arrasou|sensacional|adorei)\b/i,
    /\b(ficou (ótimo|perfeito|lindo|excelente)|muito obrigado|valeu muito|você é incrível)\b/i,
  ],
  sad: [
    /\b(triste|chateado|decepcionado|desanimado|perdi|não deu certo|deu errado|fracassou)\b/i,
    /\b(infelizmente|lamentavelmente|que pena|tô mal)\b/i,
  ],
};

// Dica de tom injetada no system prompt quando emoção é detectada
const TONE_HINTS = {
  frustrated: 'O usuário está frustrado. Seja paciente, valide o problema antes de resolver, nunca minimize a dificuldade.',
  urgent:     'O usuário tem urgência. Seja direto e objetivo. Priorize a solução, sem rodeios.',
  confused:   'O usuário está confuso. Explique passo a passo com exemplos simples. Confirme o entendimento ao final.',
  happy:      'O usuário está satisfeito. Mantenha o tom positivo e leve.',
  sad:        'O usuário está desanimado. Seja empático, encorajador e solidário antes de resolver o problema.',
  neutral:    '',
};

/**
 * Detecta a emoção dominante na mensagem.
 * @param {string} message
 * @returns {'frustrated'|'urgent'|'confused'|'happy'|'sad'|'neutral'}
 */
export function detectEmotion(message) {
  const scores = {};

  for (const [emotion, patterns] of Object.entries(EMOTION_PATTERNS)) {
    const matches = patterns.filter(p => p.test(message)).length;
    if (matches > 0) scores[emotion] = matches;
  }

  if (Object.keys(scores).length === 0) return 'neutral';

  return Object.entries(scores).sort((a, b) => b[1] - a[1])[0][0];
}

/** Retorna dica de tom para o prompt de sistema */
export function getEmotionToneHint(emotion) {
  return TONE_HINTS[emotion] || '';
}

/** Estágio do pipeline: detecta emoção e injeta no contexto */
export async function emotionDetect(ctx) {
  const emotion   = detectEmotion(ctx.userMessage);
  const toneHint  = getEmotionToneHint(emotion);

  if (emotion !== 'neutral') {
    console.log(`  [emotionDetect] emoção: ${emotion}`);
  }

  return {
    context: { emotion, toneHint },
  };
}
