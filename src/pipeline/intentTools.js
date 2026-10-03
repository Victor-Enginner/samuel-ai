/**
 * intentTools — garante que as ferramentas CERTAS estejam disponíveis para pedidos de desktop, mesmo sem sobreposição
 * lexical com a descrição delas. Antes: "descubra onde está o CapCut" → 0 ferramentas → o modelo respondeu "nenhuma
 * ferramenta de inspeção do Windows está disponível" (falso). E, no outro extremo, mandar TODAS as 78 estoura o limite do Groq.
 * Aqui: intenção → poucos nomes de ferramenta (o chamador só usa os que existem de fato).
 */
const RULES = [
  {
    name: 'abrir/iniciar programa',
    // "abre o capcut", "inicia o vs code", "lança o cursor" — exclui pastas/sites/arquivos (têm ferramentas próprias)
    re: /\b(abr[ei]r?|abra|abre|inici\w+|execut\w+|lan[cç]\w+|rod[ae]r?|lig[ae]r?)\b(?!.{0,20}\b(pasta|site|link|url|arquivo|documento|foto|imagem)\b)/i,
    tools: ['abrir_programa'],
  },
  {
    name: 'achar programa/arquivo',
    re: /\b(onde (est[aá]|fica|esta|foi)|descubr\w+|descobr\w+|encontr\w+|localiz\w+|procur\w+|ach[ae]r?)\b/i,
    tools: ['abrir_programa', 'python_skill', 'file_io'],
  },
  {
    name: 'organizar arquivos',
    re: /\b(organiz\w+|arrum\w+|classific\w+|separ\w+ (os |as )?(arquivos|fotos|imagens|documentos)|limp\w+ (a |o )?(pasta|[aá]rea de trabalho|downloads?))\b/i,
    tools: ['organizar_arquivos', 'file_io'],
  },
  {
    name: 'criar vídeo',
    re: /\b(cri\w+|ger\w+|faz\w*|produz\w*|render\w+|mont\w+|edit\w+)\b.{0,40}\bv[ií]deos?\b/i,
    tools: ['video_renderizar', 'canal_dark_criar_pacote_video', 'abrir_programa'],
  },
  {
    name: 'apps externas (MoneyPrinter, estúdios de IA, MiniMax, Open Notebook)',
    re: /\b(money ?printer|youtube shorts|open[- ]?generative|higgsfield|muapi|open[- ]?notebook|notebook ?lm|minimax|mmx|apps? externos?|programas? externos?)\b/i,
    tools: ['apps_externas', 'moneyprinter', 'minimax_cli'],
  },
  {
    name: 'imagem por IA local (grátis, sem nuvem)',
    re: /\b(gera\w*|cri\w+|faz\w*|desenh\w+|ger\w+)\b.{0,30}\b(imagem|imagens|foto|ilustra[cç][aã]o|arte)\b.{0,40}\b(ia|local|offline|gr[aá]tis)\b|\b(imagem|arte) (por|com|de) ia\b|\bz-?image\b|\bstable[- ]?diffusion\b/i,
    tools: ['imagem_local', 'gerar_imagem'],
  },
  {
    name: 'vídeo generativo por IA (nuvem)',
    re: /\b(v[ií]deo|clipe)s?\b.{0,40}\b(com ia|por ia|de ia|generativ\w+|ia generativa)\b|\b(texto para v[ií]deo|text[- ]to[- ]video|fal\.?ai|openrouter.{0,20}v[ií]deo|veo ?3|sora|kling|seedance|wan ?2|ltx)\b/i,
    tools: ['video_ia', 'video_renderizar', 'moneyprinter'],
  },
  {
    name: 'conhecimento sobre modelos de IA',
    re: /\b(melhores?|mais (novo|nova|antigo|antiga|recente)s?|quais|qual|list\w+|compar\w+)\b.{0,60}\b(llms?|modelos?( de (ia|linguagem|intelig[eê]ncia))?|agis?|gpt|claude|gemini|llama|qwen|deepseek|mistral|gemma|grok)\b|\b(agi|llms?)\b/i,
    tools: ['modelos_ia'],
  },
];

/** @returns {string[]} nomes de ferramenta sugeridos (sem duplicar), na ordem de prioridade */
export function intentToolNames(message) {
  const m = String(message || '');
  const out = [];
  for (const r of RULES) if (r.re.test(m)) for (const t of r.tools) if (!out.includes(t)) out.push(t);
  return out;
}
