/**
 * Estágio 1 — Arbiter
 * Decide: pergunta simples (rápida) ou precisa de raciocínio profundo?
 *
 * Estratégia em duas camadas:
 *   1. Regex fast-path — custo zero, cobre casos óbvios
 *   2. Embedding similarity — classifica intenção para tudo que não bate regex
 */

import { embed, cosineSim } from '../memory/embeddings.js';

// ── Camada 1: Regex fast-path ─────────────────────────────────────────────────

const SIMPLE_PATTERNS = [
  /^(que|qual) (horas?|hora) (são|é)/i,
  /^(bom dia|boa tarde|boa noite|oi|olá|oie|ei)\b/i,
  /^(obrigad[oa]|valeu|thanks?)\b/i,
  /^(tchau|até logo|bye|adeus)\b/i,
  /^(tudo bem|como vai|como você está)\b/i,
  /^(quem é você|qual (é o )?seu nome|o que você (é|faz))\b/i,
  /^(qual (é a |a )?data|que dia (é hoje|hoje é))\b/i,
];

const COMPLEX_PATTERNS = [
  /\b(cria|criar|faz|fazer|gera|gerar)\b.*(skill|ferramenta|tool)/i,
  /^(abre|abrir|execut[ae]|roda|rodar|inicia|iniciar)\b/i,
  /^(pesquisa|busca|procura|search|googl)\b/i,
  /^(salva|grava|anota|lembra|memoriza)\b/i,
  /\b(refaz|reescreve|melhora|otimiza)\b.*(skill)/i,
  /\b(instala|instalar|remove|remover|deleta|deletar)\b/i,
  /\b(screenshot|captura|print)\b/i,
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
  const msg = ctx.userMessage.trim();

  // Camada 1: regex (custo zero)
  const regexSimple  = SIMPLE_PATTERNS.some(p => p.test(msg));
  const regexComplex = COMPLEX_PATTERNS.some(p => p.test(msg));

  if (regexSimple && !regexComplex) {
    ctx.isSimple = true;
    return { context: { isSimple: true } };
  }

  if (regexComplex) {
    ctx.isSimple = false;
    return { context: { isSimple: false } };
  }

  // Camada 2: embedding similarity para mensagens ambíguas
  const intent = await classifyByEmbedding(msg);

  ctx.isSimple = intent === 'simple';
  return { context: { isSimple: ctx.isSimple } };
}
