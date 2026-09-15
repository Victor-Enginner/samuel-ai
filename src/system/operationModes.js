/**
 * Modos de operação do Samuel OS.
 * Primeira entrega: estado por sessão + contexto + filtro de tools por modo.
 */

const DEFAULT_MODE = 'chat';

const MODES = {
  chat: {
    id: 'chat',
    label: 'Chat normal',
    description: 'Conversa geral, perguntas, comandos simples e uso amplo das tools.',
    memoryScope: 'geral',
    allowedTools: null,
    promptHint: 'Modo chat normal: responda com equilíbrio, use tools quando forem claramente úteis.',
  },
  desenvolvedor: {
    id: 'desenvolvedor',
    label: 'Modo desenvolvedor',
    description: 'Ajuda profissional para analisar projetos, planejar patches, codar e validar.',
    memoryScope: 'dev',
    allowedTools: ['modo_operacao', 'dev_projeto_analisar', 'codar', 'file_io', 'tools_catalogo', 'auditoria_pipeline', 'diagnostico_sistema'],
    promptHint: 'Modo desenvolvedor: leia contexto antes de editar, prefira planos pequenos, valide com testes e evite reescritas grandes.',
  },
  canal_dark: {
    id: 'canal_dark',
    label: 'Modo canal dark',
    description: 'Produção faceless: ideias, pesquisa, roteiro, prompts, edição manual e publicação revisada.',
    memoryScope: 'canal_dark',
    allowedTools: [
      'canal_dark_gerar_ideias',
      'canal_dark_criar_pacote_video',
      'agentes_especialistas',
      'navegador_assistido',
      'rotinas_usuario',
      'web_search',
      'browser_search',
      'browser_open',
      'gerar_imagem',
      'gerar_video',
      'auditoria_pipeline',
      'modo_operacao',
    ],
    promptHint: 'Modo canal dark: ajude a produzir conteúdo faceless com curadoria humana. Nunca publique automaticamente sem confirmação.',
  },
  pesquisa: {
    id: 'pesquisa',
    label: 'Modo pesquisa',
    description: 'Busca, comparação, resumo de fontes, organização de referências e perguntas de investigação.',
    memoryScope: 'pesquisa',
    allowedTools: ['modo_operacao', 'web_search', 'browser_search', 'browser_open', 'memoria_buscar', 'memory_search', 'agentes_especialistas'],
    promptHint: 'Modo pesquisa: priorize fontes, perguntas boas, síntese clara e separação entre fato, hipótese e opinião.',
  },
  estudo: {
    id: 'estudo',
    label: 'Modo estudo',
    description: 'Aprendizado guiado, explicações, revisão, exercícios e plano de estudo.',
    memoryScope: 'estudo',
    allowedTools: ['modo_operacao', 'memoria_trabalho_status', 'memory_search', 'memoria_buscar', 'web_search', 'browser_search', 'rotinas_usuario'],
    promptHint: 'Modo estudo: explique passo a passo, cheque entendimento e transforme assuntos em exercícios pequenos.',
  },
  diagnostico: {
    id: 'diagnostico',
    label: 'Modo diagnóstico',
    description: 'Estado do Samuel, providers, ferramentas, memória, voz, auditoria e problemas do PC.',
    memoryScope: 'diagnostico',
    allowedTools: ['modo_operacao', 'diagnostico_sistema', 'diagnostico_modelos', 'tools_catalogo', 'auditoria_pipeline', 'memoria_trabalho_status', 'python_skill', 'system_info'],
    promptHint: 'Modo diagnóstico: seja direto, mostre status, causa provável e próximo passo seguro.',
  },
  trabalho: {
    id: 'trabalho',
    label: 'Modo trabalho',
    description: 'Abrir ambiente de trabalho, organizar rotina, sites, pastas e tarefas recorrentes.',
    memoryScope: 'trabalho',
    allowedTools: ['modo_operacao', 'modo_trabalho', 'rotinas_usuario', 'navegador_assistido', 'browser_open', 'browser_search', 'python_skill', 'lembrete_criar'],
    promptHint: 'Modo trabalho: seja operacional, execute rotinas aprovadas e peça confirmação para ações sensíveis.',
  },
};

const _sessionModes = new Map();

function normMode(value) {
  return String(value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\s-]+/g, '_')
    .trim();
}

export function listModes() {
  return Object.values(MODES).map(mode => ({ ...mode, allowedTools: mode.allowedTools ? [...mode.allowedTools] : null }));
}

export function getMode(modeId = DEFAULT_MODE) {
  const key = normMode(modeId) || DEFAULT_MODE;
  return MODES[key] || null;
}

export function getSessionMode(sessionId = 'default') {
  return getMode(_sessionModes.get(sessionId) || DEFAULT_MODE);
}

export function setSessionMode(sessionId = 'default', modeId = DEFAULT_MODE) {
  const mode = getMode(modeId);
  if (!mode) return null;
  _sessionModes.set(sessionId, mode.id);
  return mode;
}

export function clearSessionMode(sessionId = 'default') {
  _sessionModes.delete(sessionId);
  return getMode(DEFAULT_MODE);
}

export function filterToolsForMode(tools = [], mode = getMode(DEFAULT_MODE)) {
  if (!mode?.allowedTools) return tools;
  const allowed = new Set(mode.allowedTools);
  return tools.filter(tool => allowed.has(tool.name));
}

export function buildModeContext(mode = getMode(DEFAULT_MODE)) {
  if (!mode) return '';
  return [
    `Modo ativo: ${mode.label}.`,
    `Objetivo: ${mode.description}`,
    `Memória por modo: ${mode.memoryScope}.`,
    `Diretriz: ${mode.promptHint}`,
  ].join('\n');
}

export function modeStatus(sessionId = 'default') {
  const active = getSessionMode(sessionId);
  return {
    active,
    modes: listModes(),
  };
}
