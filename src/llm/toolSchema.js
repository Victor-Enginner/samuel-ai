/**
 * toolSchema — normaliza o JSON Schema das ferramentas antes de mandar ao provedor (Groq, OpenRouter…).
 *
 * Problema real (log de 2026-09-20): "HTTP 400: invalid JSON schema for tool anydoc, tools[2].function.parameters".
 * 16 ferramentas nativas declaram `required: true` DENTRO da propriedade — isso não é JSON Schema válido
 * (o correto é `required: ['nome']` no objeto pai). Provedores estritos rejeitam a requisição INTEIRA, e o
 * Samuel cai para um modelo pior sem ninguém perceber. Em vez de editar 16 arquivos, normalizamos num ponto só:
 * o booleano vira entrada no `required` do pai. Recursivo (items / objetos aninhados). Não muta o original.
 */
export function sanitizeToolParameters(schema) {
  const fallback = { type: 'object', properties: {} };
  if (!schema || typeof schema !== 'object') return fallback;
  const out = fix(schema);
  if (out.type !== 'object') out.type = 'object';
  if (!out.properties || typeof out.properties !== 'object') out.properties = {};
  return out;
}

function fix(node) {
  if (Array.isArray(node)) return node.map(fix);
  if (!node || typeof node !== 'object') return node;

  const copy = {};
  for (const [k, v] of Object.entries(node)) {
    if (k === 'required' && typeof v === 'boolean') continue; // tratado pelo objeto pai
    if (k === 'properties' && v && typeof v === 'object' && !Array.isArray(v)) {
      const props = {};
      const req = new Set(Array.isArray(node.required) ? node.required : []);
      for (const [name, spec] of Object.entries(v)) {
        if (spec && typeof spec === 'object' && spec.required === true) req.add(name);
        props[name] = fix(spec);
      }
      copy.properties = props;
      if (req.size) copy.required = [...req];
      continue;
    }
    if (k === 'required' && Array.isArray(v)) {
      if (!('properties' in node)) copy.required = v; // sem properties o pai não recalcula
      continue; // com properties, é reconstruído acima (união)
    }
    copy[k] = fix(v);
  }
  return copy;
}
