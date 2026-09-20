/**
 * Adapters Index — Índice de todos os adapters de frameworks multi-agentes
 */

export { default as AutoGenAdapter, autogenAdapter } from './autogen_adapter.js';
export { default as CrewAIAdapter, crewaiAdapter } from './crewai_adapter.js';
export { default as LangGraphAdapter, langgraphAdapter } from './langgraph_adapter.js';

// Exportar todos os adapters como um objeto
export const adapters = {
  autogen: null,
  crewai: null,
  langgraph: null,
};

// Função para obter adapter por nome
export async function getAdapter(name) {
  switch (name.toLowerCase()) {
    case 'autogen':
      const { autogenAdapter } = await import('./autogen_adapter.js');
      return autogenAdapter;
    case 'crewai':
      const { crewaiAdapter } = await import('./crewai_adapter.js');
      return crewaiAdapter;
    case 'langgraph':
      const { langgraphAdapter } = await import('./langgraph_adapter.js');
      return langgraphAdapter;
    default:
      throw new Error(`Adapter not found: ${name}`);
  }
}

// Listar adapters disponíveis
export function listAdapters() {
  return ['autogen', 'crewai', 'langgraph'];
}
