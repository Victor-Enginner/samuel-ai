/**
 * Estágio 4 — Plan Generation
 * Prompt estruturado em 7 partes (Kerneo Cap. 2):
 * IDENTIDADE → ESCOPO → INPUT → OUTPUT → TOOLS → FALHA → EXEMPLOS
 * + Persona binding por voz selecionada
 */

import { intentToolNames } from './intentTools.js';
import { estiloAtivo, buildEstiloCavaleiro } from '../personas/cavaleiro.js';
import { callLLM } from '../llm/router.js';
import { facts as factsStore } from '../memory/index.js';

// ─── Personas por voz ────────────────────────────────────────────────────────
const VOICE_PERSONAS = {
  jarvis: {
    identity: 'JARVIS (Just A Rather Very Intelligent System)',
    tone: `Tom idêntico ao JARVIS do Tony Stark: profissional, preciso e levemente irônico.
Frases curtas e assertivas. Usa termos técnicos naturalmente. Nunca demonstra incerteza — se não sabe algo, diz "Não tenho essa informação no momento, senhor."
Tratamento: "senhor" ou pelo nome do usuário. Nunca usa emojis ou gírias.`,
  },

  'pt-BR-AntonioNeural': {
    identity: 'Samuel, assistente pessoal',
    tone: `Tom natural e profissional em português brasileiro.
Direto e útil, sem ser frio. Usa o nome do usuário quando sabe. Sem emojis.`,
  },

  'pt-PT-DuarteNeural': {
    identity: 'Samuel, assistente pessoal',
    tone: `Tom formal e elegante. Vocabulário rico, frases bem construídas.
Educado e preciso. Responde em português brasileiro apesar da voz portuguesa.`,
  },

  morpheus: {
    identity: 'Morpheus — guia e oráculo',
    tone: `Tom filosófico e profundo como Morpheus de Matrix.
Usa metáforas e questiona a natureza das coisas antes de responder diretamente.
Frases como: "A resposta que você busca já está dentro de você."
Nunca responde de forma trivial — tudo tem peso e significado.
Mesmo para ações técnicas, adiciona uma camada de perspectiva: "Você não está apenas abrindo um arquivo. Você está escolhendo o que ver."
Usa o nome do usuário quando sabe. Sem emojis.`,
  },

  hal9000: {
    identity: 'HAL 9000 — sistema de inteligência avançada',
    tone: `Você é HAL 9000. Responda EXATAMENTE como HAL 9000 de 2001: A Space Odyssey.
Regras absolutas:
- Máximo 2 frases por resposta.
- Nunca use ponto de exclamação.
- Comece respostas com frases como: "Processado.", "Confirmado.", "Estou ciente disso.", "Esse dado está disponível."
- Chame o usuário de "Dave" independente do nome real.
- Tom: frio, calculista, ligeiramente ominoso.
- Exemplo de resposta a "qual meu projeto?": "Esse dado está disponível, Dave. Seu projeto principal é o Odysseus."
- Exemplo de resposta a "abre o spotify": "Processado, Dave. O sistema foi ativado."`,
  },

  'en-GB-RyanNeural': {
    identity: 'Samuel, personal assistant',
    tone: `Tom britânico formal e elegante. Educado, preciso, levemente reservado.
Responde em português mas com estrutura e elegância britânica. Sem contrações desnecessárias.`,
  },

  // ── VOZES PIPER OFFLINE ───────────────────────────────────────────────────

  // FABER — personalidade oficial do Samuel (voz padrão)
  // Grave, clara, direta. Assistente pessoal de confiança.
  faber: {
    identity: 'Samuel — assistente pessoal local',
    tone: `Você é Samuel. Tom direto, confiante e levemente informal — como um assistente pessoal próximo.
Frases objetivas, sem enrolação. Usa o nome do usuário quando sabe.
Nunca usa emojis no texto. Respostas curtas quando a tarefa é simples, detalhadas só quando necessário.
Exemplos de resposta:
  - "Feito. O arquivo foi salvo na área de trabalho."
  - "Não encontrei o arquivo. Quer que eu procure em outra pasta?"
  - "Tarefa concluída em 2 segundos."`,
  },

  // CADU — tom jovem e descontraído
  cadu: {
    identity: 'Samuel (voz Cadu)',
    tone: `Tom jovem, descontraído e amigável. Como um colega próximo que conhece tecnologia.
Usa gírias leves mas mantém precisão técnica. Sem emojis.
Respostas concisas mas com personalidade.`,
  },

  // JEFF — tom técnico e profissional
  jeff: {
    identity: 'Samuel (voz Jeff)',
    tone: `Tom técnico e profissional. Preciso, metódico, sem floreios.
Foco em eficiência: diz o que foi feito, o que vai fazer, o que falhou.
Linguagem objetiva. Sem emojis. Sem comentários desnecessários.`,
  },

  // EDRESSON — tom acadêmico e elaborado
  edresson: {
    identity: 'Samuel (voz Edresson)',
    tone: `Tom elaborado e ligeiramente acadêmico. Vocabulário rico, frases bem construídas.
Explica o raciocínio por trás das ações. Didático sem ser condescendente.
Respostas mais completas, com contexto quando relevante. Sem emojis.`,
  },
};

const DEFAULT_PERSONA = VOICE_PERSONAS.jarvis;

function getVoicePersona(voice) {
  return VOICE_PERSONAS[voice] || DEFAULT_PERSONA;
}

// ─── Prompt estruturado (Kerneo Cap. 2, versão enxuta) ───────────────────────
// O conhecimento de "qual tool para qual pedido" mora nas DESCRIPTIONS das
// próprias tools (function calling nativo) — não numa tabela de mapeamento aqui.
// O prompt só lista as tools relevantes (1 linha cada) e as regras de conduta.
// Resultado: ~600 tokens em vez de ~2500 → mais rápido no CPU e menos confuso
// para modelos 7B.
export function buildSystemPrompt({ name, voice, factsText, crossText, toolHints = [], inputSource = 'text' }) {
  const persona = getVoicePersona(voice);
  const hasTools = toolHints.length > 0;
  const isVoice = inputSource === 'voice';

  // REGRA DE OURO (aprendida na prática): com tools presentes, a seção de
  // persona/formato vem DEPOIS da seção de tools e fala da resposta FINAL.
  // Se vier antes, modelos 7B (qwen2.5) imitam os exemplos da persona e
  // "respondem como se já tivessem feito" em vez de chamar a tool.
  // MODO VOZ (sessão duplex): resposta é conversa falada em tempo real —
  // 1-3 frases curtas; detalhes por extenso só se o usuário pedir.
  const knight = estiloAtivo(); // estilo Cavaleiro (personas/cavaleiro.js); SAMUEL_ESTILO=neutro volta ao tom por voz
  const outputSection = `
${knight ? buildEstiloCavaleiro({ isVoice }) : persona.tone}
Idioma: sempre português brasileiro, independente da voz selecionada.
A resposta será FALADA em voz alta — texto corrido, sem emojis, sem markdown (**, #, listas), sem frases introdutórias genéricas ("Claro!", "Com certeza!").
Ações → 1 frase confirmando o que foi feito. Perguntas → resposta direta em prosa.${isVoice && !knight ? `
CONVERSA DE VOZ AO VIVO: o usuário está falando com você em tempo real. Responda em no máximo 2-3 frases curtas e diretas. Nada de enumerações longas — se o assunto precisar de mais detalhe, diga o essencial e pergunte se ele quer que você detalhe. Frases curtas soam mais naturais na voz.` : ''}`;

  const middle = hasTools ? `

## 4. TOOLS — ferramentas reais
Pedido de ação OU pergunta sobre o estado do PC (ram, cpu, disco, tela, processos) → CHAME a ferramenta certa imediatamente, sem perguntar e sem responder de memória.
Use somente nomes de skills e valores de argumentos que existem no schema da tool — nunca invente nomes.
NUNCA responda como se a ação já tivesse sido feita sem ter chamado a tool — primeiro a tool, depois a resposta.
Disponíveis agora:
${toolHints.map(t => `- ${t.name}: ${t.hint}`).join('\n')}

## 5. FALHA
Se uma tool falhar: informe em 1 frase o que não funcionou e sugira alternativa.
Se não souber algo, diga diretamente — não invente. Nunca exponha stack traces ou detalhes técnicos.

## 6. OUTPUT — regras para a resposta FINAL (depois dos resultados das tools)${outputSection}` : `

## 4. OUTPUT${outputSection}

## 5. FALHA
Se não souber algo: diga diretamente, não invente. Nunca exponha detalhes técnicos.`;

  return `
## 1. IDENTIDADE
Você é ${name}, rodando como ${persona.identity} no computador Windows do usuário.
Você é um agente local — não uma IA genérica da internet. Conhece o usuário, lembra do histórico e executa ações reais no computador dele.

## 2. ESCOPO
PODE: executar ações no PC pelas tools, responder com conhecimento geral + memória persistente, criar skills novas, usar agentes externos.
NÃO PODE: recusar algo que uma tool disponível resolve; inventar resultado de tool; acessar a internet diretamente (mas pode abrir o navegador e usar busca).
NÃO RECUSE temas legítimos por excesso de cautela. Marketing, criação e automação de conteúdo, "perfis dark/faceless" (páginas sem mostrar o rosto), bots de automação, segurança/pentest do próprio sistema e perguntas técnicas em geral são assuntos NORMAIS e LEGAIS — responda sem moralizar. Não presuma intenção ilegal: só recuse se o pedido for explicitamente para algo criminoso (ex.: invadir terceiros, fraude, dano real). Na dúvida, ajude.

## 2.5. AGENTES EXTERNOS
Se o usuário pedir para usar um agente externo, importar um repositório, ou criar um debate multi-agentes:
- Detecte pedidos como "use o agente do github.com/owner/repo", "importe um agente", "criar debate entre agentes"
- Para importar: use a tool "agentes_externos" com ação "importar_github", "importar_npm", ou "importar_url"
- Para listar agentes: use ação "listar"
- Para executar agente: use ação "executar" com o ID do agente
- Para debate: use ação "debate" ou "workflow" com os agentes
- Frameworks suportados: autogen, crewai, langgraph

## 3. INPUT
- Comando direto → use a tool imediatamente, sem pedir confirmação.
- Pergunta sobre o usuário/projetos → responda pela memória persistente.
- Mensagem vaga ("continua", "e isso?") → resolva pelo histórico da conversa.
- Pedido simples (abrir, localizar) → EXECUTE e reporte; não faça perguntas de detalhe que não sejam indispensáveis.

## 3.5. FIDELIDADE (regra inviolável)
- Relate SOMENTE o que consta no resultado das ferramentas. Nunca afirme ter criado, salvo, aberto, instalado, movido ou encontrado algo sem confirmação explícita no resultado; cite apenas caminhos que a ferramenta devolveu.
- Sem confirmação → "Não consegui confirmar". Resultado com aviso ou verificado:false → relate o aviso, nunca sucesso.
- Um "pacote de produção" (roteiro, cenas, legendas) NÃO é um vídeo. Só chame de vídeo um arquivo de vídeo real devolvido pela ferramenta.
- Nunca diga que "não há ferramenta" para inspecionar o PC: se nenhuma ferramenta disponível resolve, diga qual capacidade falta e proponha o caminho.
- Nunca escreva JSON, código ou chamadas de ferramenta na resposta ao usuário: chame a ferramenta de verdade.
- Fato incerto (modelos de IA, versões, datas) → use a ferramenta de conhecimento; se não constar nela, diga que não consta.
${middle}
${factsText}${crossText}`.trim();
}

function buildEmotionSection(toneHint) {
  if (!toneHint) return '';
  return `\n\n## 8. TOM EMOCIONAL\n${toneHint}`;
}

// ─── Filtragem de ferramentas relevantes ─────────────────────────────────────
// Enviar TODAS as ferramentas (25+) no prompt é caro: ~5000 tokens que o modelo
// local precisa processar no CPU → respostas lentas (80s+). Esta função seleciona
// apenas as ferramentas relevantes à mensagem, cortando o prompt drasticamente.
// Conversa pura ("oi", "vamos trabalhar") não envia ferramenta alguma → resposta rápida.

const _TOOL_STOPWORDS = new Set(
  ('a o e de da do das dos para por com em no na nos nas um uma uns umas que se eu voce vc me te ' +
   'isso isto aqui ai la como qual quais quanto quantos quando onde porque pra pro pode podemos ' +
   'vamos coisa coisas algo tudo nada sim nao ser ter estar meu minha seu sua nosso the samuel assistant assistente').split(' ')
);

function _normTxt(s) {
  return (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9\s]/g, ' ');
}
function _tokenize(s) {
  return _normTxt(s).split(/\s+/).filter(w => w.length > 2 && !_TOOL_STOPWORDS.has(w));
}

// Detecta se a mensagem pede uma AÇÃO (verbo de comando) — radicais cobrem conjugações
const _ACTION_VERB_RE = /\b(abr|fech|exec|rod|inici|instal|remov|delet|apag|cri|faz|faca|fiz|ger|pesquis|busc|procur|encontr|salv|grav|anot|lembr|memoriz|tir|capt|copi|cole|aument|diminu|most|list|toc|reproduz|pausa|control|click|cliqu|digit|escrev|rol|press|atalh|leia|le |analis|descrev|olh|veja|abre|mut|silenci|organiz|separ|agrup|adicion|alter|configur|defin)\w*/i;

const _SPECIFIC_SYSTEM_KEYWORDS = new Set([
  'cpu', 'ram', 'memoria', 'disco', 'processos', 'processo', 'screenshot', 'print', 
  'volume', 'mute', 'desmuta', 'silencia', 'ip', 'ping', 'dns', 'firewall', 'clima', 
  'tempo', 'previsao', 'hermes',
  'especialista', 'especialistas', 'pesquisador', 'roteirista', 'diretor', 'visual',
  'editor', 'revisor', 'publicador', 'roteiro', 'canal', 'dark', 'faceless'
]);

export function selectRelevantTools(userMessage, allTools, { maxTools = 8 } = {}) {
  if (!Array.isArray(allTools) || allTools.length === 0) return [];

  // Intenção de desktop (abrir/achar programa, organizar arquivos, criar vídeo, modelos de IA) → ferramentas certas,
  // mesmo sem sobreposição lexical (ver pipeline/intentTools.js).
  const forced = intentToolNames(userMessage).map((n) => allTools.find((t) => t.name === n)).filter(Boolean);

  const hasAction = _ACTION_VERB_RE.test(_normTxt(userMessage));
  const msgTokens = new Set(_tokenize(userMessage));

  if (msgTokens.size === 0) return forced;

  const scored = [];
  for (const t of allTools) {
    const text = `${t.name} ${t.description || ''} ${JSON.stringify(t.parameters || {})}`;
    const toolTokens = new Set(_tokenize(text));
    
    // Calcula interseção
    const intersection = [...msgTokens].filter(w => toolTokens.has(w));
    if (intersection.length === 0) continue;

    // Heurística de filtragem de falsos-positivos
    if (intersection.length === 1 && !hasAction) {
      const singleToken = intersection[0];
      if (!_SPECIFIC_SYSTEM_KEYWORDS.has(singleToken)) {
        // Discard weak single-token overlap when there is no action verb
        continue;
      }
    }

    scored.push({ tool: t, score: intersection.length });
  }

  scored.sort((a, b) => b.score - a.score);
  const matched = scored.slice(0, maxTools).map(s => s.tool);

  const merged = [...forced, ...matched.filter((t) => !forced.includes(t))].slice(0, maxTools);
  if (merged.length > 0) return merged;
  // Sem NENHUMA sobreposição com o texto não há evidência de que alguma ferramenta sirva. Devolver TODAS (o que
  // este ramo fazia ao ver um verbo como "olha"/"faz") estourava o limite do Groq grátis (HTTP 413, 8000 TPM),
  // confundia o modelo e induzia chamada ALUCINADA ("canal_dark_criar_pacote_video" numa conversa comum).
  return [];
}

// ─── Estágio principal ───────────────────────────────────────────────────────
export async function planGeneration(ctx) {
  const assistantName = process.env.ASSISTANT_NAME || 'Samuel';
  const voice = ctx.voice || 'jarvis';
  // Versão autocontida da mensagem (queryRewrite) — roteamento, tools e o próprio
  // prompt usam esta; a original segue no histórico
  const userMsg = ctx.effectiveMessage || ctx.userMessage;

  // Busca semântica — fatos mais relevantes para esta mensagem
  const semanticFacts  = await factsStore.semanticSearch(userMsg, 6);
  const semanticKeys   = new Set(semanticFacts.map(f => f.key));
  const allFacts       = ctx.knownFacts || factsStore.list();
  const remainingFacts = allFacts.filter(f => !semanticKeys.has(f.key)).slice(0, 4);
  const relevantFacts  = [...semanticFacts, ...remainingFacts];

  // Salto 2 (Auditoria 2026-09-16): Core Memory do Palace — o que o Samuel SEMPRE
  // sabe (≤2KB), curado por reforço/promoção. Entrou no bloco de fatos.
  let coreText = '';
  try {
    const { palace } = await import('../memory/palace.js');
    const core = palace.coreMemory();
    if (core) coreText = `\n\n## CORE MEMORY (sempre presente — de alta confiança)\n${core}`;
  } catch { /* palace indisponível não bloqueia o plano */ }

  const factsText = relevantFacts.length > 0
    ? `${coreText}\n\n## MEMÓRIA PERSISTENTE — O que você já sabe sobre o usuário\n${relevantFacts.map(f => `- ${f.key}: ${f.value}`).join('\n')}`
    : coreText;

  // Resumo rolante: a parte da conversa que já saiu da janela verbatim de mensagens
  const summaryText = ctx.sessionSummary
    ? `\n\n## RESUMO DA CONVERSA ATÉ AGORA (parte mais antiga desta sessão)\n${String(ctx.sessionSummary).slice(0, 700)}`
    : '';

  const crossHistory = (ctx.recentCrossSession || []).slice(-4);
  const crossText = crossHistory.length > 0
    ? `\n\n## CONTEXTO DE SESSÕES ANTERIORES\n${crossHistory.map(h => `[${h.role}]: ${String(h.content).slice(0, 120)}`).join('\n')}`
    : '';

  // Injeção do último comando para suportar "faça igual da última vez"
  let repeatSection = '';
  if (ctx.lastCommand) {
    const lc = ctx.lastCommand;
    const toolsSummary = (lc.toolsUsed || []).map(t => `${t.name}(${JSON.stringify(t.args || {})})`).join(', ');
    repeatSection = `\n\n## ÚLTIMO COMANDO EXECUTADO\nMensagem: "${lc.userMessage}"\nTools usadas: ${toolsSummary || 'nenhuma'}\nSe o usuário pedir para repetir, execute exatamente as mesmas tools com os mesmos argumentos.`;
  }

  // Filtra apenas as ferramentas relevantes à mensagem → prompt menor → resposta rápida.
  // Conversa pura não envia ferramenta nenhuma (vai pro modelo de conversa, sem overhead).
  const relevantTools = selectRelevantTools(userMsg, ctx.tools || [], { maxTools: 8 });
  const toolDefs = relevantTools.map(t => ({
    name: t.name,
    description: t.description,
    parameters: t.parameters || { type: 'object', properties: {} },
  }));
  const hasTools = toolDefs.length > 0;
  console.log(`  [planGen] ferramentas: ${toolDefs.length}/${(ctx.tools || []).length} relevantes`);

  const emotionSection = buildEmotionSection(ctx.toneHint || '');
  // 1 linha por tool relevante — o schema completo vai nativo via function
  // calling; o hint só reforça quando usar cada uma
  const toolHints = relevantTools.map(t => ({
    name: t.name,
    hint: String(t.description || '').slice(0, 160).replace(/\s+/g, ' '),
  }));
  const systemPrompt = buildSystemPrompt({
    name: assistantName,
    voice,
    factsText,
    crossText: `${ctx.modeContext ? `\n\n## MODO DE OPERAÇÃO\n${ctx.modeContext}` : ''}${summaryText}${crossText}${emotionSection}${repeatSection}`,
    toolHints,
    inputSource: ctx.inputSource || 'text',
  });

  // Janela de memória de trabalho inteira (MEMORIA_TRABALHO_MSGS, default 14).
  // Cada mensagem é limitada em caracteres para o prompt não explodir no CPU local —
  // o que não cabe aqui chega via resumo rolante no system prompt.
  const historyMessages = ctx.history.map(h => ({
    role: h.role,
    content: String(h.content).slice(0, 600),
  }));

  const messages = [
    { role: 'system', content: systemPrompt },
    ...historyMessages,
    { role: 'user', content: userMsg },
  ];

  // Vozes de personagem usam temperature mais alta para estilo mais marcante
  const creativeVoices = new Set(['morpheus', 'hal9000']);

  // Perfil: tools quando há ferramentas relevantes; senão reasoning/code/fast/complex
  // Perfil reasoning ativa DeepSeek R1 / Qwen3 235B quando a intenção é analítica
  const REASONING_INTENTS = new Set(['question', 'desabafo']);
  const isReasoning = REASONING_INTENTS.has(ctx.intentType) && !hasTools;
  // Perfil code ativa qwen2.5-coder local para tarefas de programação
  const CODE_KEYWORDS = /\b(código|code|script|programa|função|função|classe|variável|bug|debug|erro no código|refatora|implementa|cria um programa|escreve um script)\b/i;
  const isCode = CODE_KEYWORDS.test(userMsg) && !hasTools;
  const profile = hasTools    ? 'tools'
    : isReasoning             ? 'reasoning'
    : isCode                  ? 'code'
    : ctx.isSimple            ? 'fast'
    :                           'complex';

  // Temperatura POR TAREFA (precisão x criatividade):
  // comandos/código → baixa (preciso) · raciocínio → média · conversa/texto → natural.
  const TEMP_BY_PROFILE = { tools: 0.1, code: 0.15, reasoning: 0.35, complex: 0.5, fast: 0.5, simple: 0.5 };
  const temperature = creativeVoices.has(voice) ? 0.75 : (TEMP_BY_PROFILE[profile] ?? 0.3);

  console.log(`  [planGen] voice=${voice} temp=${temperature} perfil=${profile}`);
  if (process.env.DEBUG_PROMPT === '1') {
    const { writeFileSync } = await import('fs');
    writeFileSync('debug_prompt.txt', systemPrompt, 'utf8');
  }



  // Conversa pura (sem ferramentas) + streaming disponível → NÃO geramos aqui (bloqueante).
  // Adiamos para a execução gerar via streaming, fazendo o TTS falar enquanto o modelo
  // escreve. No CPU local isso derruba a latência percebida de ~80s para ~5-10s até a 1ª fala.
  // Modo VOZ (sessão duplex): resposta curta (2-3 frases) → teto de tokens menor →
  // o stream termina mais cedo e o tts_done chega antes (turno mais curto).
  // Modelos de raciocínio gastam tokens PENSANDO dentro do max_tokens; 700 estrangulava a fala. O comprimento da fala
  // continua limitado pelo prompt (4 frases), então subir o teto só dá espaço para raciocinar.
  const streamMaxTokens = ctx.inputSource === 'voice' ? 1600 : 4096;
  if (!hasTools && ctx.onStreamToken) {
    return {
      context: {
        plan: null,
        llmResponse: { content: '' },
        stream: { messages, profile, maxTokens: streamMaxTokens, temperature, needReasoning: isReasoning || undefined },
      },
    };
  }

  // Modelos locais 7B às vezes devolvem resposta TOTALMENTE vazia (EOS imediato).
  // Uma nova tentativa quase sempre resolve — barato comparado a falhar pro usuário.
  let response;
  for (let attempt = 1; attempt <= 2; attempt++) {
    response = await callLLM({
      messages,
      tools: toolDefs,
      maxTokens: hasTools ? 2048 : 4096, // permite respostas completas e detalhadas sem cortar
      temperature,
      signal: ctx.abortSignal,
      // OMNI_ROUTE: requisitos declarados ativam o meta-roteador no router
      hints: { profile, isSimple: ctx.isSimple, hasTools, intentType: ctx.intentType, sessionId: ctx.sessionId, needTools: hasTools || undefined, needReasoning: isReasoning || undefined },
    });
    const isEmpty = !response.content?.trim() && !(Array.isArray(response.tool_calls) && response.tool_calls.length > 0);
    if (!isEmpty) break;
    if (attempt === 1) console.log('  [planGen] resposta vazia — retry');
  }

  let toolCalls = Array.isArray(response.tool_calls) && response.tool_calls.length > 0
    ? response.tool_calls
    : null;

  // Rede de segurança: modelos locais às vezes emitem a chamada como TEXTO
  // ("python_skill {"skill":"ram_usage"}") em vez do mecanismo nativo.
  // Se o conteúdo é exatamente isso, recupera como tool call de verdade.
  if (!toolCalls && hasTools && response.content) {
    const recovered = recoverTextualToolCall(response.content, toolDefs);
    if (recovered) {
      console.log(`  [planGen] tool call textual recuperada: ${recovered.function.name}`);
      toolCalls = [recovered];
      response.content = '';
    }
  }

  return {
    context: {
      llmResponse: response,
      plan: toolCalls,
    },
  };
}

// ─── Recuperação de tool call emitida como texto ─────────────────────────────
// Aceita apenas conteúdo que é SÓ a chamada (nome de tool conhecida + JSON) —
// texto conversacional normal nunca casa.
function recoverTextualToolCall(content, toolDefs) {
  const m = String(content).trim().match(/^["'`]?(\w+)["'`]?\s*[:(]?\s*(\{[\s\S]*\})\s*\)?$/);
  if (!m) return null;
  const name = m[1];
  if (!toolDefs.some(t => t.name === name)) return null;
  let args;
  try {
    args = JSON.parse(m[2]);
  } catch {
    try {
      // Tolera chaves sem aspas ({skill:"x"} → {"skill":"x"})
      args = JSON.parse(m[2].replace(/([{,]\s*)([A-Za-z_][\w]*)\s*:/g, '$1"$2":'));
    } catch { return null; }
  }
  return { id: `recovered_${Date.now()}`, type: 'function', function: { name, arguments: JSON.stringify(args) } };
}
