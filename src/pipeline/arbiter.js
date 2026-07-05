/**
 * Estágio 1 — Arbiter
 * Decide: pergunta simples (rápida) ou precisa de raciocínio profundo?
 * Também classifica o tipo de intenção: greeting, question, command, conversation, desabafo
 *
 * Estratégia em duas camadas:
 *   1. Regex fast-path — custo zero, cobre casos óbvios
 *   2. Embedding similarity — classifica intenção para tudo que não bate regex
 */

import { embed, cosineSim } from '../memory/embeddings.js';

// ── Normalização para match exato ────────────────────────────────────────────
// "oi, lembra do que falamos?" NÃO é uma saudação simples — só "oi"/"oi samuel" é.
// Os padrões simples exigem match da mensagem INTEIRA (após remover pontuação e
// vocativo), senão o fast-path sequestra mensagens com conteúdo real.

const _ASSISTANT_NAME = (process.env.ASSISTANT_NAME || 'Samuel')
  .toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '');

export function stripForExactMatch(msg) {
  return msg
    .toLowerCase()
    .trim()
    .replace(/[?!.,;:…]+$/g, '')
    .replace(new RegExp(`^${_ASSISTANT_NAME}[,!:\\s]+`, 'i'), '')
    .replace(new RegExp(`[,\\s]+${_ASSISTANT_NAME}$`, 'i'), '')
    .trim();
}

// ── Tipos de intenção ────────────────────────────────────────────────────────

const GREETING_FULL = /^(bom dia|boa tarde|boa noite|oi|olá|oie|ei|hey|e aí|opa|tchau|até logo|bye|adeus|até mais|falou)$/i;
const THANKS_FULL   = /^(obrigad[oa]|muito obrigad[oa]|valeu|thanks?|grat[oa])$/i;

/**
 * Classifica o tipo de intenção por regex antes do embedding.
 * Retorna: 'greeting' | 'question' | 'command' | 'conversation' | 'desabafo' | null
 */
function classifyIntentType(msg) {
  const exact = stripForExactMatch(msg);
  if (GREETING_FULL.test(exact)) return 'greeting';
  if (THANKS_FULL.test(exact)) return 'conversation';
  if (/\b(estou|tô|me sinto|sinto|cansan|chaten|frustrad|deprimid|triste|ansios|sozinho|preciso de ajuda)\b/i.test(msg)) return 'desabafo';
  // Saudação/agradecimento no INÍCIO de mensagem maior ("bom dia, abre o spotify")
  // não decide a intenção — remove o prefixo e classifica o resto.
  const body = msg
    .replace(/^(bom dia|boa tarde|boa noite|oi|olá|oie|ei|hey|e aí|opa)[,!.\s]+/i, '')
    .replace(/^(obrigad[oa]|muito obrigad[oa]|valeu|thanks?)[,!.\s]+(?:mas\s+|porém\s+|porem\s+)?/i, '');
  if (/^(abre|abrir|fecha|fechar|execut[ae]|roda|rodar|inicia|iniciar|instala|remove|remover|deleta|cria|faz|gera|pesquisa|busca|salva|lembra|anota|tira|copia|aumenta|diminui|mostra|lista|listar|adiciona|adicionar|ativa|ativar)\b/i.test(body)) return 'command';
  if (/\?$/.test(msg) || /^(o que|qual|quem|como|quando|onde|por que|porque|quanto|quantos|você lembra|lembra)\b/i.test(body)) return 'question';
  return 'conversation';
}

// ── Camada 1: Regex fast-path ─────────────────────────────────────────────────
// Todos exigem match COMPLETO da mensagem normalizada — nunca por prefixo.

const SIMPLE_PATTERNS = [
  /^(que|qual) (horas?|hora) (são|é)( agora)?$/i,
  /^(bom dia|boa tarde|boa noite|oi|olá|oie|ei|hey|e aí|opa)$/i,
  /^(obrigad[oa]|muito obrigad[oa]|valeu|thanks?)$/i,
  /^(tchau|até logo|bye|adeus|até mais|falou)$/i,
  /^(tudo bem|tudo certo|como vai( você)?|como você está)$/i,
  /^(quem é você|qual (é o )?seu nome|o que você (é|faz))$/i,
  /^(qual (é a |a )?data( de hoje| atual)?|que dia (é hoje|hoje é)|data de hoje)$/i,
  /^(voce|você) (adiciona|insere|cadastra) (sites|programas|itens|ferramentas) sozinho( ao modo de trabalho)?$/i,
];

const COMPLEX_PATTERNS = [
  /\b(cria|criar|faz|fazer|gera|gerar)\b.*(skill|ferramenta|tool)/i,
  /^(abre|abrir|execut[ae]|roda|rodar|inicia|iniciar)\b/i,
  /^(pesquisa|busca|procura|search|googl)\b/i,
  /^(salva|grava|anota|lembra|memoriza)\b/i,
  /\b(refaz|reescreve|melhora|otimiza)\b.*(skill)/i,
  /\b(instala|instalar|remove|remover|deleta|deletar)\b/i,
  /\b(screenshot|captura|print)\b/i,
  // Comandos de janela / browser avançados
  /\b(desagrupad[ao]|separad[ao]|nova janela|janelas? separadas?|janela independente)\b/i,
  /\b(mesmos sites|os mesmos|abre novamente|repita|igual da (última|ultima) vez|faça igual)\b/i,
  /\b(fecha|fechar).*(abas?|janelas?|aba do|janela do)\b/i,
  /\b(organiza|organizar).*(janelas?|tela)\b/i,
  /\b(pasta|diretório|directory|downloads|documentos|área de trabalho)\b/i,
  /\b(procur[ae]|encontr[ae]).*(arquivo|pasta|documento|pdf|docx|xlsx)\b/i,
  /\b(anote?|cria uma nota|salva uma nota)\b/i,
  /\b(volume|mute|mutar|silenci[ae]|aumenta|aumentar|diminui|diminuir)\b.*\b(som|áudio|audio)\b/i,
  // Visão computacional e controle
  /\b(o que (tem|está|há) na (tela|minha tela)|analisa a tela|lê a tela|vê a tela)\b/i,
  /\b(analisa|descreve|olha|vê).*(tela|janela|aberto|erro|código|tela do)\b/i,
  /\b(clica|clique|pressiona|digita|escreve|rola).*(tela|botão|janela|mouse)\b/i,
  /\b(ctrl|alt|win|shift)\s*[+].+/i,
  /\b(atalho|shortcut|hotkey)\b/i,
  /\b(modo\s+de\s+trabalho|modo\s+trabalho)\b/i,
];

// ── Camada 2: Exemplos rotulados para embedding similarity ───────────────────

const INTENT_EXAMPLES = {
  simple: [
    'oi',
    'olá tudo bem',
    'bom dia como você está',
    'obrigado pela ajuda',
    'valeu',
    'tchau até mais',
    'qual seu nome',
    'quem é você',
    'que horas são',
    'qual a data de hoje',
    'como vai você',
    'tudo certo',
    'ok entendi',
    'show',
  ],
  complex: [
    'abre o spotify',
    'abrir o navegador',
    'pesquisa sobre inteligência artificial',
    'busca notícias de tecnologia',
    'cria uma skill para tirar screenshot',
    'fazer uma ferramenta de calendário',
    'salva que meu nome é Victor',
    'lembra que eu prefiro tema escuro',
    'executa o script de backup',
    'rodar o servidor',
    'tira um screenshot',
    'copia o texto da tela',
    'aumenta o volume',
    'mostra os processos rodando',
    'quanto de RAM está sendo usado',
    'instala a skill de clima',
    'remove a skill antiga',
    'abre o vscode',
    'abre o whatsapp',
    'pesquisa no google',
  ],
};

// Cache dos embeddings dos exemplos (calculado uma vez, lazy)
let _intentCache = null;

async function getIntentCache() {
  if (_intentCache) return _intentCache;

  console.log('  [arbiter] pré-computando embeddings de intenção...');
  const entries = [];

  for (const [label, examples] of Object.entries(INTENT_EXAMPLES)) {
    for (const text of examples) {
      const vec = await embed(text);
      entries.push({ label, text, vec });
    }
  }

  _intentCache = entries;
  console.log(`  [arbiter] ${entries.length} exemplos indexados ✓`);
  return entries;
}

/**
 * Classifica a intenção por embedding similarity.
 * Retorna 'simple' | 'complex' | 'unknown'
 */
async function classifyByEmbedding(message) {
  try {
    const cache = await getIntentCache();
    const msgVec = await embed(message);

    // Acumula score médio por label
    const scores = {};
    const counts = {};

    for (const entry of cache) {
      const sim = cosineSim(msgVec, entry.vec);
      scores[entry.label] = (scores[entry.label] || 0) + sim;
      counts[entry.label] = (counts[entry.label] || 0) + 1;
    }

    // Score médio por label
    const avg = {};
    for (const label of Object.keys(scores)) {
      avg[label] = scores[label] / counts[label];
    }

    // Diferença mínima para considerar classificação confiante
    const CONFIDENCE_THRESHOLD = 0.02;
    const diff = (avg.complex || 0) - (avg.simple || 0);

    console.log(`  [arbiter] embedding scores — simple: ${(avg.simple||0).toFixed(3)}, complex: ${(avg.complex||0).toFixed(3)}, diff: ${diff.toFixed(3)}`);

    if (diff > CONFIDENCE_THRESHOLD)  return 'complex';
    if (diff < -CONFIDENCE_THRESHOLD) return 'simple';
    return 'unknown'; // empate → deixa pipeline decidir
  } catch (err) {
    console.warn(`  [arbiter] embedding classify falhou: ${err.message?.slice(0, 60)}`);
    return 'unknown';
  }
}

// ── Arbiter principal ─────────────────────────────────────────────────────────

export async function arbiter(ctx) {
  // Usa a versão autocontida (queryRewrite) — classifica o que a mensagem
  // realmente significa, não a forma abreviada do follow-up
  const msg = (ctx.effectiveMessage || ctx.userMessage).trim();

  // Classifica tipo de intenção (usada pelo cache TTL e pelo TTS)
  const intentType = classifyIntentType(msg);

  // Camada 1: regex (custo zero)
  // Simples exige match EXATO da mensagem inteira; complexo continua por padrão parcial.
  const exact        = stripForExactMatch(msg);
  const regexSimple  = SIMPLE_PATTERNS.some(p => p.test(exact));
  const regexComplex = COMPLEX_PATTERNS.some(p => p.test(msg));

  if (regexSimple) {
    ctx.isSimple = true;
    ctx.intentType = intentType;
    const arbiterDecision = { route: 'simple', source: 'regex_exact', intentType, exact };
    return { context: { isSimple: true, intentType, regexSimple: true, arbiterDecision } };
  }

  if (regexComplex) {
    ctx.isSimple = false;
    ctx.intentType = intentType;
    const arbiterDecision = { route: 'complex', source: 'regex_complex', intentType, exact };
    return { context: { isSimple: false, intentType, regexSimple: false, arbiterDecision } };
  }

  // Se a intenção foi reconhecida como comando por regex estrutural, nunca deixa
  // embedding reduzir para simples. É o anti-sequestro de "oi, cria..." e afins.
  if (intentType === 'command') {
    ctx.isSimple = false;
    ctx.intentType = intentType;
    const arbiterDecision = { route: 'complex', source: 'intent_command', intentType, exact };
    return { context: { isSimple: false, intentType, regexSimple: false, arbiterDecision } };
  }

  // Camada 2: embedding similarity para mensagens ambíguas
  const intent = await classifyByEmbedding(msg);

  ctx.isSimple = intent === 'simple';
  ctx.intentType = intentType;
  const arbiterDecision = {
    route: ctx.isSimple ? 'simple' : 'complex',
    source: intent === 'unknown' ? 'embedding_unknown' : 'embedding',
    intentType,
    exact,
  };
  return { context: { isSimple: ctx.isSimple, intentType, regexSimple: false, arbiterDecision } };
}
