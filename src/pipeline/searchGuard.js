/**
 * searchGuard — decide se uma frase é MESMO um pedido de busca antes de o atalho (skillFastPath) agir SEM LLM.
 *
 * Por que existe: o atalho abria pesquisa sempre que via "pesquis*"/"busc*"/"procur*" em qualquer ponto da fala.
 * Reais (log de 2026-09-20):
 *   "…uma pesquisa para mim aí no YouTube"          → pesquisou "para mim ai"  (sem assunto nenhum)
 *   "…eu tô fazendo algumas pesquisas … mudanças…"   → pesquisou uma FRASE INTEIRA no Google (era só conversa)
 * Um atalho sem LLM tem que ser CONSERVADOR: na dúvida, devolve null e deixa o LLM perguntar/entender.
 */

// Só formas de comando/infinitivo. "pesquisas" (substantivo plural), "pesquisando", "pesquisei" NÃO são pedidos.
export const SEARCH_VERB = /\b(pesquisa|pesquise|pesquisar|pesquisem|busca|busque|buscar|procura|procure|procurar)\b/;

const ENGINE_WORD = /\b(google|youtube|internet|web|navegador|online)\b/;

// Palavras "de enchimento": sozinhas não são assunto de pesquisa.
const FILLER = new Set(`para mim ai ali la ca pra voce vc isso isto esse essa este esta uma um umas uns coisa coisas algo alguma
algum favor por mais agora ja entao ne o a os as de do da dos das em no na nos nas e que me meu minha eu ele ela tambem so
pesquisa pesquisas busca samuel momento nesse neste gostaria queria quero preciso pode poderia fizesse faca fazer faz sobre`.split(/\s+/));

const FIRST_PERSON_START = /^(eu|nos|a gente|tambem|entao|ah|bom|mas|porque|pois)\b/;
const STATEMENT_VERB = /\b(estou|estava|estamos|to|tenho|tinha|fiz|fizemos|fazendo|acho|achei|sei|vou)\b/;

/**
 * @param {{ msg: string, verb: string, query: string }} p   (tudo já normalizado: minúsculo, sem acento)
 */
export function isPlausibleSearch({ msg, verb, query }) {
  const q = String(query || '').trim();
  if (q.length < 2) return false;

  // "busca"/"procura" sem dizer ONDE (google/youtube/…) quase nunca é web ("procura meu celular", "busca o arquivo").
  if (/^(busc|procur)/.test(verb) && !ENGINE_WORD.test(msg)) return false;

  const words = q.split(/\s+/);
  if (words.length > 10) return false; // comando de busca é curto; frase longa = conversa
  if (FIRST_PERSON_START.test(q)) return false;
  if (STATEMENT_VERB.test(q)) return false;

  // Precisa de pelo menos UM termo de conteúdo (≥3 letras e fora da lista de enchimento).
  const content = words.filter((w) => w.length >= 3 && !FILLER.has(w));
  return content.length >= 1;
}
