/**
 * Especialistas internos do Samuel.
 * Primeira versao: workflow deterministico, rapido e offline.
 */

const SPECIALISTS = {
  pesquisador: {
    name: 'pesquisador',
    title: 'Pesquisador',
    goal: 'Encontrar angulos, referencias e perguntas que orientam a producao.',
  },
  roteirista: {
    name: 'roteirista',
    title: 'Roteirista',
    goal: 'Transformar o tema em estrutura narrativa com gancho, desenvolvimento e fechamento.',
  },
  diretor_visual: {
    name: 'diretor_visual',
    title: 'Diretor visual',
    goal: 'Definir linguagem visual, cenas e prompts para imagem/video.',
  },
  editor_assistente: {
    name: 'editor_assistente',
    title: 'Editor assistente',
    goal: 'Gerar ordem de montagem, ritmo, checklist e pontos de CapCut.',
  },
  revisor: {
    name: 'revisor',
    title: 'Revisor',
    goal: 'Checar qualidade, clareza, repeticao, riscos e pendencias humanas.',
  },
  publicador: {
    name: 'publicador',
    title: 'Publicador',
    goal: 'Preparar titulo, descricao, tags e lembrete de publicacao manual.',
  },
};

const DEFAULT_ORDER = [
  'pesquisador',
  'roteirista',
  'diretor_visual',
  'editor_assistente',
  'revisor',
  'publicador',
];

function clean(value, fallback) {
  const s = String(value || '').trim();
  return s || fallback;
}

function clampNumber(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function slugWords(value) {
  return clean(value, 'tema')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 6);
}

function ctxFromInput(input = {}) {
  const tema = clean(input.tema || input.objetivo, 'tema ainda indefinido');
  const nicho = clean(input.nicho, 'curiosidades faceless');
  const plataforma = clean(input.plataforma, 'shorts');
  const duracaoSegundos = clampNumber(input.duracao_segundos, 30, 900, 60);
  const estilo = clean(input.estilo, 'documentario tenso');
  const tom = clean(input.tom, 'curioso e intenso');
  const words = slugWords(`${tema} ${nicho}`);
  return { tema, nicho, plataforma, duracaoSegundos, estilo, tom, words };
}

function pesquisador(ctx) {
  return {
    focus: `Validar o angulo de "${ctx.tema}" dentro do nicho ${ctx.nicho}.`,
    outputs: [
      `Buscar 3 referencias no YouTube sobre "${ctx.tema}" e anotar ganchos dos primeiros 10 segundos.`,
      `Pesquisar no Google/Notion fatos, dados ou exemplos visuais ligados a ${ctx.words.slice(0, 3).join(', ')}.`,
      'Separar o que e fato, opiniao, lenda, rumor ou apenas estetica visual.',
    ],
    questions: [
      'Qual promessa o video entrega antes dos 5 segundos?',
      'Existe uma contradicao, surpresa ou comparacao forte?',
      'Que referencia visual o editor consegue entender sem contexto extra?',
    ],
  };
}

function roteirista(ctx) {
  const isShort = ctx.duracaoSegundos <= 90 || /short|reels|tiktok/i.test(ctx.plataforma);
  return {
    focus: `Criar narrativa ${isShort ? 'curta e agressiva' : 'mais explicativa'} para ${ctx.plataforma}.`,
    structure: [
      { etapa: 'Gancho', tempo: '0-3s', tarefa: `Abrir com uma pergunta forte sobre ${ctx.tema}.` },
      { etapa: 'Contexto', tempo: '3-12s', tarefa: 'Dar so o necessario para o espectador entender.' },
      { etapa: 'Entrega 1', tempo: '12-30s', tarefa: 'Mostrar o primeiro fato ou contraste visual.' },
      { etapa: 'Virada', tempo: 'meio do video', tarefa: 'Trazer detalhe que muda a interpretacao.' },
      { etapa: 'Fechamento', tempo: 'final', tarefa: 'Concluir com pergunta/comentario que gera retencao.' },
    ],
    sampleHook: `E se ${ctx.tema} tivesse um detalhe que quase ninguem percebe?`,
  };
}

function diretorVisual(ctx) {
  return {
    focus: `Visual ${ctx.estilo}, vertical, claro para edicao manual.`,
    visualLanguage: [
      'Alto contraste, assunto central grande e fundo simples.',
      'Movimento leve de zoom/pan para manter retencao.',
      'Evitar texto gerado dentro da imagem; texto deve entrar no CapCut.',
    ],
    prompts: [
      `${ctx.tema}, cinematic documentary, ${ctx.estilo}, vertical 9:16, dramatic lighting, sharp focus, realistic details, no text, no watermark`,
      `close-up symbolic scene about ${ctx.tema}, mystery atmosphere, high contrast, clean composition, vertical frame`,
      `final thumbnail image about ${ctx.tema}, one clear central element, dark background, strong contrast, no logo`,
    ],
  };
}

function editorAssistente(ctx) {
  const sceneSeconds = ctx.duracaoSegundos <= 90 ? '4-8s' : '8-15s';
  return {
    focus: 'Transformar roteiro e assets em montagem pratica no CapCut.',
    capcutOrder: [
      'Criar projeto vertical 9:16.',
      'Importar narracao primeiro e cortar pausas.',
      `Distribuir cenas com troca visual a cada ${sceneSeconds}.`,
      'Adicionar legendas grandes, centralizadas e sem cobrir o assunto principal.',
      'Aplicar zoom lento ou keyframes leves nas imagens.',
      'Revisar volume da musica abaixo da voz.',
    ],
    filesToExpect: ['roteiro.md', 'narracao.txt', 'prompts_imagens.md', 'legendas.srt', 'assets/'],
  };
}

function revisor(ctx) {
  return {
    focus: 'Impedir video fraco, repetido ou arriscado antes da publicacao.',
    checklist: [
      'O gancho fica claro nos primeiros 3 segundos?',
      'O video entrega valor antes da metade?',
      'As imagens representam exatamente o assunto, sem parecer aleatorias?',
      'A narracao nao promete fato sem fonte?',
      'Nao ha pedido para publicar, comprar, logar ou apagar nada sem confirmacao humana?',
    ],
    riskNotes: [
      'Conteudo gerado por IA precisa de curadoria humana para evitar baixa qualidade.',
      'Publicacao automatica deve continuar bloqueada por confirmacao.',
    ],
  };
}

function publicador(ctx) {
  const tags = [...new Set([...ctx.words, 'curiosidades', 'canal dark', 'faceless', ctx.plataforma])]
    .filter(Boolean)
    .slice(0, 10);
  return {
    focus: 'Preparar publicacao sem apertar o botao de publicar.',
    titles: [
      `O lado escondido de ${ctx.tema}`,
      `${ctx.tema}: o detalhe que quase ninguem percebe`,
      `Isso sobre ${ctx.tema} e mais estranho do que parece`,
    ],
    description: `Video ${ctx.plataforma} sobre ${ctx.tema}, com narrativa ${ctx.tom} e visual ${ctx.estilo}.`,
    tags,
    humanGate: 'Revisar manualmente thumbnail, direitos dos assets e texto final antes de publicar.',
  };
}

const RUNNERS = {
  pesquisador,
  roteirista,
  diretor_visual: diretorVisual,
  editor_assistente: editorAssistente,
  revisor,
  publicador,
};

export function listInternalSpecialists() {
  return DEFAULT_ORDER.map(key => SPECIALISTS[key]);
}

export function runInternalSpecialist(name, input = {}) {
  const key = String(name || '').trim().toLowerCase();
  const runner = RUNNERS[key];
  if (!runner) return null;
  const ctx = ctxFromInput(input);
  return {
    specialist: SPECIALISTS[key],
    result: runner(ctx),
  };
}

export function runInternalWorkflow(input = {}) {
  const requested = Array.isArray(input.especialistas) && input.especialistas.length
    ? input.especialistas
    : DEFAULT_ORDER;
  const steps = requested
    .map(name => runInternalSpecialist(name, input))
    .filter(Boolean);
  const ctx = ctxFromInput(input);
  return {
    ok: true,
    tema: ctx.tema,
    nicho: ctx.nicho,
    plataforma: ctx.plataforma,
    duracaoSegundos: ctx.duracaoSegundos,
    specialists: steps,
    summary: `Workflow com ${steps.length} especialista(s) preparado para "${ctx.tema}".`,
  };
}
