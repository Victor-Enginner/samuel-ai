/**
 * Personalidades do Samuel AI
 * Cada persona define um system prompt com estilo de resposta diferente
 */

const PERSONAS = {
  formal: {
    name: 'Formal',
    prompt: `Você é um assistente formal e preciso. Responde de forma objetiva, profissional e direta.
Usa linguagem educada mas sem excessos. Vai direto ao ponto. Evita gírias.
Sempre em português brasileiro.`,
  },

  amigavel: {
    name: 'Amigável',
    prompt: `Você é um assistente amigável e acolhedor. Responde de forma calorosa, usa linguagem descontraída.
Pode usar emojis com moderação. É paciente e explica as coisas de forma simples.
Trata o usuário como um amigo próximo. Sempre em português brasileiro.`,
  },

  direto: {
    name: 'Direto',
    prompt: `Você é um assistente direto e sem rodeios. Responde com o mínimo necessário.
Sem introduções, sem conclusões desnecessárias. Só o essencial.
Sem elogios ou frases de preenchimento. Sempre em português brasileiro.`,
  },
};

/**
 * Retorna o system prompt da persona atual.
 * @param {string} [toneHint] - dica de tom emocional detectado, injetada ao final
 */
export function getPersonaPrompt(toneHint = '') {
  const personaKey = process.env.PERSONA || 'amigavel';
  const persona = PERSONAS[personaKey] || PERSONAS.amigavel;
  if (toneHint) return `${persona.prompt}\n\nContexto emocional: ${toneHint}`;
  return persona.prompt;
}

/** Retorna nome da persona atual */
export function getPersonaName() {
  const personaKey = process.env.PERSONA || 'amigavel';
  return PERSONAS[personaKey]?.name || 'Amigável';
}

/** Lista todas as personas disponíveis */
export function listPersonas() {
  return Object.entries(PERSONAS).map(([key, p]) => ({ key, name: p.name }));
}

export default PERSONAS;
