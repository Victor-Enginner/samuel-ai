/**
 * Catalogo e contrato das tools.
 * Centraliza metadados, risco e validação simples de argumentos.
 */

const DEFAULT_RISK = 'safe';

const TOOL_RISK = {
  file_io: 'sensitive',
  memory_op: 'sensitive',
  projeto_contexto: 'sensitive',
  modo_trabalho: 'safe',
  navegador_assistido: 'safe',
  gerar_imagem: 'sensitive',
  gerar_video: 'sensitive',
  codar: 'sensitive',
  abrir_programa: 'safe',       // só abre programas do índice de instalados e confirma o processo
  video_renderizar: 'sensitive', // grava arquivos e usa CPU
  modelos_ia: 'safe',            // leitura de base verificada
  youtube_agent_install: 'sensitive', // npm install + escreve .env do Lumen (achado do loop de evolução)
  flowise_execute: 'sensitive',       // executa fluxos externos (achado do loop de evolução)
  hexstrike: 'sensitive',
  dev_projeto_analisar: 'safe',
  python_skill: 'sensitive',
  skill_create: 'sensitive',
  skill_remove: 'dangerous',
  // Novas tools de agentes externos
  agentes_externos: 'sensitive',
  agente_executar: 'sensitive',
  agente_importar: 'sensitive',
  agente_remover: 'dangerous',
  sandbox_gerenciar: 'sensitive',
  framework_executar: 'sensitive',
  debate_criar: 'sensitive',
  workflow_executar: 'sensitive',
};

const PYTHON_SKILL_RISK = {
  janela_fechar_todas: 'sensitive',
  computer_control: 'sensitive',
  clipboard_paste: 'sensitive',
  abrir_janelas_separadas: 'safe',
  system_audit: 'safe',
  port_scanner: 'sensitive',
  suspicious_processes: 'safe',
  // Só LEEM o estado do PC (Get-CimInstance/Get-PSDrive/Get-Process/Get-Dns…/Get-NetFirewall…/netstat -ano): sem pedir confirmação.
  ram_usage: 'safe',
  cpu_usage: 'safe',
  disk_usage: 'safe',
  list_processes: 'safe',
  check_dns: 'safe',
  firewall_status: 'safe',
  network_connections: 'safe',
};

function getSchema(tool) {
  return tool?.parameters && typeof tool.parameters === 'object'
    ? tool.parameters
    : { type: 'object', properties: {}, required: [] };
}

function typeOk(value, type) {
  if (!type) return true;
  if (Array.isArray(type)) return type.some(t => typeOk(value, t));
  if (type === 'array') return Array.isArray(value);
  if (type === 'number') return typeof value === 'number' && Number.isFinite(value);
  if (type === 'integer') return Number.isInteger(value);
  if (type === 'boolean') return typeof value === 'boolean';
  if (type === 'object') return value !== null && typeof value === 'object' && !Array.isArray(value);
  if (type === 'string') return typeof value === 'string';
  return true;
}

export function validateToolArgs(tool, args = {}) {
  if (!tool) return { ok: false, errors: ['Tool nao encontrada.'] };
  const schema = getSchema(tool);
  const props = schema.properties || {};
  const required = schema.required || [];
  const errors = [];

  if (schema.type && schema.type !== 'object') {
    errors.push(`Schema raiz deve ser object, recebeu ${schema.type}.`);
  }

  for (const key of required) {
    if (args[key] === undefined || args[key] === null || args[key] === '') {
      errors.push(`Parametro obrigatorio ausente: ${key}.`);
    }
  }

  for (const [key, value] of Object.entries(args || {})) {
    const spec = props[key];
    if (!spec) continue;
    if (!typeOk(value, spec.type)) {
      errors.push(`Parametro "${key}" deveria ser ${Array.isArray(spec.type) ? spec.type.join('|') : spec.type}.`);
    }
    if (spec.enum && value !== undefined && !spec.enum.includes(value)) {
      errors.push(`Parametro "${key}" invalido: "${value}". Use: ${spec.enum.join(', ')}.`);
    }
  }

  return { ok: errors.length === 0, errors };
}

export function getToolRisk(toolName, args = {}) {
  if (toolName === 'python_skill') {
    return PYTHON_SKILL_RISK[args.skill] || TOOL_RISK.python_skill;
  }

  if (toolName === 'file_io') {
    if (['delete', 'move', 'write'].includes(args.action)) return 'dangerous';
    if (['append', 'copy'].includes(args.action)) return 'sensitive';
    return 'safe';
  }

  if (toolName === 'memory_op' && args.action === 'delete') return 'dangerous';
  // hexstrike: leitura (health) é segura; comando genérico e scans ativos são sensíveis
  if (toolName === 'hexstrike' && args.action === 'health') return 'safe';
  if (toolName === 'hexstrike') return 'dangerous';
  if (toolName === 'projeto_contexto' && args.acao === 'deletar') return 'dangerous';
  if (toolName === 'modo_trabalho' && args.action === 'remover') return 'sensitive';
  if (toolName === 'navegador_assistido') {
    const site = String(args.site || '').toLowerCase();
    if (args.acao === 'abrir' && /studio|youtube_studio|publica|upload/.test(site)) return 'sensitive';
    return 'safe';
  }

  if (toolName === 'codar') {
    if (args.modo === 'planejar') return 'safe';
    if (args.modo === 'completo') return 'dangerous';
    return 'sensitive';
  }

  if (toolName === 'apps_externas') {
    if (args.action === 'instalar') return 'dangerous'; // baixa e instala código de terceiros
    if (['iniciar', 'parar'].includes(args.action)) return 'sensitive';
    return 'safe';
  }
  if (toolName === 'imagem_local') return args.action === 'gerar' ? 'sensitive' : 'safe'; // usa GPU/CPU por minutos e grava arquivos
  if (toolName === 'video_ia') return args.action === 'gerar' ? 'dangerous' : 'safe'; // gasta dinheiro (créditos fal.ai/OpenRouter)
  if (toolName === 'moneyprinter') return ['gerar', 'cancelar'].includes(args.action) ? 'sensitive' : 'safe';
  if (toolName === 'minimax_cli') return args.action === 'executar' && args.comando !== 'quota' ? 'sensitive' : 'safe'; // gasta o plano pago

  if (toolName === 'organizar_arquivos') {
    if (args.action === 'aplicar') return 'dangerous'; // move arquivos do usuário
    if (args.action === 'desfazer') return 'sensitive';
    return 'safe';                                   // planejar = só lista, não move nada
  }

  return TOOL_RISK[toolName] || DEFAULT_RISK;
}

export function describeTool(tool) {
  const schema = getSchema(tool);
  const required = schema.required || [];
  const properties = Object.entries(schema.properties || {}).map(([name, spec]) => ({
    name,
    type: spec.type || 'any',
    required: required.includes(name),
    enum: spec.enum || undefined,
    description: spec.description || '',
  }));

  return {
    name: tool.name,
    description: tool.description || '',
    risk: TOOL_RISK[tool.name] || DEFAULT_RISK,
    required,
    properties,
    hasExecute: typeof tool.execute === 'function',
    valid: !!tool.name && typeof tool.execute === 'function' && schema.type === 'object',
  };
}

export function buildToolCatalog(tools = []) {
  const items = tools.map(describeTool);
  const invalid = items.filter(t => !t.valid);
  const byRisk = items.reduce((acc, tool) => {
    acc[tool.risk] = (acc[tool.risk] || 0) + 1;
    return acc;
  }, {});

  return {
    total: items.length,
    valid: items.length - invalid.length,
    invalid: invalid.map(t => t.name),
    byRisk,
    tools: items,
  };
}
