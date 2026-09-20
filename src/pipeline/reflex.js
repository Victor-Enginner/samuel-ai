/**
 * Estágio 2 — Reflex
 * Resposta instantânea para perguntas triviais sem chamar LLM.
 * Também captura comandos de voz ("use a voz do Cadu") sem precisar do LLM.
 */

import { facts, settings } from '../memory/index.js';
import { stripForExactMatch } from './arbiter.js';
import { estiloAtivo, knightReflex } from '../personas/cavaleiro.js';
import { isAssistantNameAsUser } from '../system/nameGuard.js';

const name = process.env.ASSISTANT_NAME || 'Samuel';

function userName() {
  const n = facts.get('nome') || facts.get('nome_usuario') || null;
  return isAssistantNameAsUser('nome', n, name) ? null : n; // dado antigo contaminado ("Samuel online, Samuel")
}

// Todos os testes exigem match COMPLETO da mensagem normalizada (sem pontuação
// final e sem vocativo). "oi, lembra do projeto?" passa direto para o LLM —
// reflexo enlatado jogaria fora o conteúdo da frase.
const REFLEXES = [
  {
    test: /^(que|qual) (horas?|hora) (são|é)( agora)?$/i,
    respond: () => {
      const now = new Date();
      const hora = now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
      const dia = now.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
      return `São ${hora} de ${dia}.`;
    },
  },
  {
    test: /^bom dia$/i,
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
    test: /^boa tarde$/i,
    respond: () => {
      const user = userName();
      return user ? `Boa tarde, ${user}! Como posso te ajudar?` : `Boa tarde! Como posso te ajudar?`;
    },
  },
  {
    test: /^boa noite$/i,
    respond: () => {
      const user = userName();
      return user ? `Boa noite, ${user}! Em que posso te ajudar?` : `Boa noite! Em que posso te ajudar?`;
    },
  },
  {
    test: /^(oi|olá|oie|ei|hey|e aí|opa)$/i,
    respond: () => {
      const user = userName();
      return user
        ? `${name} online, ${user}. Aguardando instruções.`
        : `${name} online. Como posso ser útil?`;
    },
  },
  {
    test: /^(obrigad[oa]|muito obrigad[oa]|valeu|thanks?)$/i,
    respond: () => `De nada! Se precisar de mais alguma coisa, é só falar.`,
  },
  {
    test: /^(tchau|até logo|bye|adeus|até mais|falou)$/i,
    respond: () => `Até mais! Foi um prazer ajudar. 👋`,
  },
  {
    test: /^(quem é você|o que você é|qual (é o )?seu nome|o que você faz)$/i,
    respond: () => {
      const user = userName();
      return user
        ? `Sou o ${name}, assistente de IA do ${user}. Rodo 100% no seu PC e lembro de você entre sessões. Em que posso te ajudar?`
        : `Sou o ${name}, seu assistente de IA local. Rodo 100% no seu PC, falo português e lembro de você entre sessões. Em que posso te ajudar?`;
    },
  },
  {
    test: /^(qual (é a |a )?data( de hoje| atual)?|que dia (é hoje|hoje é)|data (de hoje|atual))$/i,
    respond: () => {
      const hoje = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
      return `Hoje é ${hoje}.`;
    },
  },
  {
    test: /^(voce|você) (adiciona|insere|cadastra) (sites|programas|itens|ferramentas) sozinho( ao modo de trabalho)?$/i,
    respond: () => `Não, eu apenas adiciono sites ou programas ao modo de trabalho quando você me pedir explicitamente.`,
  },
];

// ── Mapa de vozes por nome coloquial ────────────────────────────────────────
const VOICE_NAMES = {
  faber: 'faber', 'faber': 'faber',
  cadu: 'cadu', 'cadu': 'cadu',
  jeff: 'jeff', 'jeff': 'jeff',
  edresson: 'edresson',
  jarvis: 'jarvis', 'antonio': 'jarvis',
};

const VOICE_CHANGE_RE = /\b(?:use|usa|mude para|mudar para|troque para|trocar para|ativa|ative|coloca)\s+(?:a\s+voz\s+(?:do?\s+)?|voz\s+)?([a-záàâãéèêíïóôõúü]+)\b/i;

export async function reflex(ctx) {
  // Só processa se Arbiter marcou como simples
  if (!ctx.isSimple) return {};

  const msg = (ctx.effectiveMessage || ctx.userMessage).trim();

  // ── Troca de voz por comando ─────────────────────────────────────────────
  const voiceMatch = msg.match(VOICE_CHANGE_RE);
  if (voiceMatch) {
    const requested = voiceMatch[1].toLowerCase();
    const voiceId   = VOICE_NAMES[requested];
    if (voiceId) {
      settings.set('voice', voiceId);
      const VOICE_LABELS = {
        faber: 'FABER (offline, voz grave)', cadu: 'CADU (offline)',
        jeff: 'JEFF (offline)', edresson: 'EDRESSON (offline)', jarvis: 'JARVIS (online)',
      };
      const response = `Voz alterada para ${VOICE_LABELS[voiceId] || voiceId}. Vou usar esta voz nas próximas respostas.`;
      ctx.onUpdate({ type: 'voice_change', voice: voiceId });
      return { stop: true, response, context: { response, voice: voiceId } };
    }
  }

  const exact = stripForExactMatch(msg);
  for (const r of REFLEXES) {
    if (r.test.test(exact)) {
      let response = r.respond();
      if (estiloAtivo()) response = knightReflex(exact, response, { name, user: userName() });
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
