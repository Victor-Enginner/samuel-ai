/**
 * Estágio 2 — Reflex
 * Resposta instantânea para perguntas triviais sem chamar LLM
 */

import { facts } from '../memory/index.js';

const name = process.env.ASSISTANT_NAME || 'Samuel';

function userName() {
  return facts.get('nome') || facts.get('nome_usuario') || null;
}

const REFLEXES = [
  {
    test: /^(que|qual) (horas?|hora) (são|é)/i,
    respond: () => {
      const now = new Date();
      const hora = now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
      const dia = now.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
      return `São ${hora} de ${dia}.`;
    },
  },
  {
    test: /^(bom dia)/i,
    respond: () => {
      const user = userName();
      const greeting = user ? `, ${user}` : '';
      const hora = new Date().getHours();
      if (hora < 12) return `Bom dia${greeting}! Posso te ajudar com algo?`;
      if (hora < 18) return `Boa tarde${greeting}! (já passou do meio-dia 😄) Posso te ajudar?`;
      return `Boa noite${greeting}! Posso te ajudar?`;
    },
  },
  {
    test: /^(boa tarde)/i,
    respond: () => {
      const user = userName();
      return user ? `Boa tarde, ${user}! Como posso te ajudar?` : `Boa tarde! Como posso te ajudar?`;
    },
  },
  {
    test: /^(boa noite)/i,
    respond: () => {
      const user = userName();
      return user ? `Boa noite, ${user}! Em que posso te ajudar?` : `Boa noite! Em que posso te ajudar?`;
    },
  },
  {
    test: /^(oi|olá|oie|ei|hey)/i,
    respond: () => {
      const user = userName();
      return user
        ? `${name} online, ${user}. Aguardando instruções.`
        : `${name} online. Como posso ser útil?`;
    },
  },
  {
    test: /^(obrigad[oa]|valeu|thanks?)/i,
    respond: () => `De nada! Se precisar de mais alguma coisa, é só falar.`,
  },
  {
    test: /^(tchau|até logo|bye|adeus)/i,
    respond: () => `Até mais! Foi um prazer ajudar. 👋`,
  },
  {
    test: /^(quem é você|o que você é|qual seu nome)/i,
    respond: () => {
      const user = userName();
      return user
        ? `Sou o ${name}, assistente de IA do ${user}. Rodo 100% no seu PC e lembro de você entre sessões. Em que posso te ajudar?`
        : `Sou o ${name}, seu assistente de IA local. Rodo 100% no seu PC, falo português e lembro de você entre sessões. Em que posso te ajudar?`;
    },
  },
  {
    test: /^(qual é a data|que dia (é hoje|hoje é)|data (de hoje|atual))/i,
    respond: () => {
      const hoje = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
      return `Hoje é ${hoje}.`;
    },
  },
];

export async function reflex(ctx) {
  // Só processa se Arbiter marcou como simples
  if (!ctx.isSimple) return {};

  const msg = ctx.userMessage;

  for (const r of REFLEXES) {
    if (r.test.test(msg)) {
      const response = r.respond();
      return {
        stop: true,
        response,
        context: { response },
      };
    }
  }

  // Não encontrou reflex, continua pipeline normalmente
  ctx.isSimple = false;
  return { context: { isSimple: false } };
}
