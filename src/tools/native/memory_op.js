/**
 * Tool: memory_op
 * Operações de memória — salvar, buscar, listar, deletar fatos
 */

import { memory } from '../../memory/index.js';

export default {
  name: 'memory_op',
  description: 'Gerencia a memória do assistente. Salva, busca, lista ou apaga informações sobre o usuário.',
  parameters: {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        enum: ['save', 'get', 'search', 'list', 'delete'],
        description: 'Ação a executar: save (salvar), get (buscar por chave), search (busca por texto), list (listar tudo), delete (apagar)',
      },
      key: {
        type: 'string',
        description: 'Chave do fato (para save, get, delete)',
      },
      value: {
        type: 'string',
        description: 'Valor do fato (para save)',
      },
      query: {
        type: 'string',
        description: 'Texto para buscar (para search)',
      },
    },
    required: ['action'],
  },

  async execute({ action, key, value, query }) {
    switch (action) {
      case 'save': {
        if (!key || !value) return { error: 'Para salvar, forneça key e value.' };
        memory.save(key, value);
        return { success: true, message: `Anotei: ${key} = ${value}` };
      }

      case 'get': {
        if (!key) return { error: 'Para buscar, forneça a key.' };
        const result = memory.get(key);
        if (result === null) return { found: false, message: `Não encontrei nada para "${key}".` };
        return { found: true, key, value: result };
      }

      case 'search': {
        if (!query) return { error: 'Para buscar, forneça a query.' };
        const results = memory.search(query);
        return { results, count: results.length };
      }

      case 'list': {
        const all = memory.list();
        return { facts: all, count: all.length };
      }

      case 'delete': {
        if (!key) return { error: 'Para apagar, forneça a key.' };
        memory.delete(key);
        return { success: true, message: `Apaguei o fato "${key}".` };
      }

      default:
        return { error: `Ação desconhecida: ${action}` };
    }
  },
};
