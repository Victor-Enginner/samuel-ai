/**
 * Tool: tools_catalogo
 * Audita e lista o catalogo de ferramentas carregadas.
 */

import { loadTools } from '../loader.js';
import { buildToolCatalog } from '../catalog.js';

export default {
  name: 'tools_catalogo',
  description: 'Lista e audita o catalogo de tools do Samuel: schemas, parametros obrigatorios, risco e tools invalidas. Use quando o usuario perguntar quais ferramentas existem, se as tools estao corretas ou quiser diagnosticar function calling.',
  parameters: {
    type: 'object',
    properties: {
      detalhado: {
        type: 'boolean',
        description: 'Se true, retorna todas as tools com propriedades. Se false, retorna apenas resumo.',
      },
    },
    required: [],
  },

  async execute({ detalhado = false } = {}) {
    const tools = await loadTools();
    const catalog = buildToolCatalog(tools);
    const message = catalog.invalid.length
      ? `Catálogo de tools: ${catalog.valid}/${catalog.total} válidas. Inválidas: ${catalog.invalid.join(', ')}.`
      : `Catálogo de tools: ${catalog.valid}/${catalog.total} válidas. Riscos: ${Object.entries(catalog.byRisk).map(([k, v]) => `${k}:${v}`).join(', ')}.`;

    return detalhado
      ? { success: true, message, catalog }
      : { success: true, message, total: catalog.total, valid: catalog.valid, invalid: catalog.invalid, byRisk: catalog.byRisk };
  },
};
