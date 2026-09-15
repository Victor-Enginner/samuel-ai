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
  dev_projeto_analisar: 'safe',
  python_skill: 'sensitive',
  skill_create: 'sensitive',
  skill_remove: 'dangerous',
};

const PYTHON_SKILL_RISK = {
  janela_fechar_todas: 'sensitive',
  computer_control: 'sensitive',
  clipboard_paste: 'sensitive',
  abrir_janelas_separadas: 'safe',
  system_audit: 'safe',
  port_scanner: 'sensitive',
  suspicious_processes: 'safe',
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
