/**
 * navCommands — comandos de NAVEGAÇÃO entre telas, tratados sem LLM (determinísticos e instantâneos).
 *   "modo holograma" · "iniciar modo holograma" · "abrir o holograma"   → 'holo'
 *   "sair do modo holograma" · "voltar para o chat"                       → 'main'
 *
 * Exigem MATCH COMPLETO da frase (depois de tirar acento/pontuação e vocativos): "o que é um holograma?" ou
 * "me explique o modo holograma do projeto" NÃO navegam — viram conversa normal. "modo chat" de propósito NÃO
 * é tratado aqui: já existe um MODO OPERACIONAL chamado chat (operationModes.js) e não podemos sequestrá-lo.
 */
const strip = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const LEAD = /^(?:(?:por favor|samuel|ei|ok|ola|oi|entao|agora)\s+)+/;
const TRAIL = /\s+(?:por favor|agora|ai|pra mim|para mim)$/;

const HOLO = 'hologra(?:ma|fico)';
const ENTER_VERB = '(?:iniciar|inicia|inicie|abrir|abre|abra|ativar|ativa|ative|ligar|liga|ligue|entrar|entra|entre|ir|vai|va|mudar|muda|mude|trocar|troca|troque|passar|passa|passe)';
const WISH = '(?:(?:quero|preciso|gostaria de|pode|poderia|vamos)\\s+)?';
const HOLO_A = new RegExp(`^(?:o )?modo (?:de )?${HOLO}$`); // "modo holograma"
const HOLO_B = new RegExp(`^${WISH}${ENTER_VERB}\\s+(?:no |em |para |pro |ao |a )?(?:o )?(?:modo )?(?:de )?${HOLO}$`); // "iniciar o modo holograma"
const LEAVE_HOLO = new RegExp(`^${WISH}(?:sair|saia|sai|encerrar|encerra|encerre|fechar|fecha|feche|desativar|desativa|desative)\\s+(?:do |de |o )?(?:o )?(?:modo )?(?:de )?${HOLO}$`);
const BACK_TO_CHAT = /^(?:(?:quero|preciso|gostaria de|pode|poderia|vamos)\s+)?(?:voltar|volta|volte|retornar|retorna|retorne|ir|vai|va)\s+(?:para |pra |pro |ao |a )?(?:o |a )?(?:chat|conversa|tela principal|tela inicial)$/;

/** @returns {'holo' | 'main' | null} */
export function matchNavCommand(message) {
  let m = strip(message);
  if (!m || m.length > 60) return null;
  m = m.replace(LEAD, '').replace(TRAIL, '').trim();
  if (HOLO_A.test(m) || HOLO_B.test(m)) return 'holo';
  if (LEAVE_HOLO.test(m) || BACK_TO_CHAT.test(m)) return 'main';
  return null;
}

/** Rotas internas permitidas (o cliente também valida: nunca navegar para URL vinda da rede). */
export const NAV_ROUTES = Object.freeze({ holo: '/holo.html', main: '/' });
