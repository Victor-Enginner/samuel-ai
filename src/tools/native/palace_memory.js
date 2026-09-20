/**
 * Tool: palace_memory
 * Salto 2 (Auditoria 2026-09-16) — Grafo Cognitivo Bitemporal (Palace Pattern).
 * Memória com relacionamentos, validade temporal e core memory curada.
 */

import palace from '../../memory/palace.js';

export default {
  name: 'palace_memory',
  description: 'Memória cognitiva avançada (grafo): lembre fatos com relações e validade temporal, busque por significado com vizinhos conectados, gerencie o core memory (o que o Samuel SEMPRE sabe). Use em vez de memory_op quando o fato tiver relação com outros ou precisar de versionamento (ex: "mudei de emprego", "agora uso Docker em vez de VM").',
  parameters: {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        enum: ['remember', 'recall', 'connect', 'core', 'set_core', 'status'],
        description: 'remember=salvar fatos (com kind/label/content), recall=busca semântica com vizinhos, connect=relacionar 2 nós, core=ver o core memory atual, set_core=promover/demover nó do core, status=estatísticas',
      },
      kind: { type: 'string', enum: ['fact', 'preference', 'project', 'person', 'event', 'skill'], description: 'Tipo do nó (para remember)' },
      label: { type: 'string', description: 'Nome curto do nó (ex: "trabalho do Victor")' },
      content: { type: 'string', description: 'Conteúdo do fato (para remember)' },
      query: { type: 'string', description: 'Consulta para recall' },
      quantidade: { type: 'number', description: 'Máximo de resultados no recall (default 6)' },
      src_id: { type: 'number', description: 'ID do nó origem (para connect)' },
      dst_id: { type: 'number', description: 'ID do nó destino (para connect)' },
      rel: { type: 'string', description: 'Tipo da relação (ex: trabalha_em, preferiu, sucedido_por)' },
      node_id: { type: 'number', description: 'ID do nó (para set_core)' },
      is_core: { type: 'boolean', description: 'true=promover ao core, false=demover (para set_core)' },
    },
    required: ['action'],
  },

  async execute({
    action, kind = 'fact', label, content, query, quantidade = 6,
    src_id, dst_id, rel, node_id, is_core = true,
  } = {}) {
    try {
      switch (action) {
        case 'remember': {
          if (!label || !content) return { error: 'Forneça label e content.' };
          const r = await palace.remember({ kind, label, content });
          const msgMap = {
            created: `Guardado: ${label}.`,
            reinforced: `Reforçado (já sabia): ${label}.`,
            versioned: `Atualizado com versionamento: o dado anterior sobre "${label}" ficou registrado como histórico (não apagado).`,
          };
          return { success: true, id: r.id, action: r.action, message: msgMap[r.action] || 'Ok.' };
        }

        case 'recall': {
          if (!query) return { error: 'Forneça a query de busca.' };
          const results = await palace.recall(query, Math.min(Number(quantidade) || 6, 12));
          if (results.length === 0) return { success: true, found: 0, message: 'Nada encontrado no palácio.' };
          return {
            success: true,
            found: results.length,
            results: results.map(r => ({
              id: r.id, tipo: r.kind, rotulo: r.label, conteudo: r.content,
              score: typeof r.score === 'number' ? Number(r.score.toFixed(3)) : undefined,
              via: r.via || null,
              core: !!r.core,
            })),
            message: `Encontrei ${results.length} memória(s)${results.some(r => r.oneHop) ? ' (incluindo conexões próximas)' : ''}.`,
          };
        }

        case 'connect': {
          if (!src_id || !dst_id || !rel) return { error: 'Forneça src_id, dst_id e rel.' };
          const created = palace.connect(src_id, dst_id, rel);
          return { success: true, created, message: created ? `Relação "${rel}" criada.` : 'A relação já existia.' };
        }

        case 'core': {
          const core = palace.coreMemory();
          return {
            success: true,
            bytes: core.length,
            core,
            message: core ? `Core memory (${core.length} bytes): ${core.slice(0, 200)}…` : 'Core memory vazio.',
          };
        }

        case 'set_core': {
          if (!node_id && node_id !== 0) return { error: 'Forneça node_id.' };
          palace.setCore(node_id, !!is_core);
          return { success: true, message: `Nó ${node_id} ${is_core ? 'promovido ao' : 'removido do'} core memory.` };
        }

        case 'status': {
          const s = palace.status();
          return {
            success: true, ...s,
            message: `Palácio: ${s.nodes} nós ativos, ${s.superseded} versionados, ${s.edges} relações, ${s.core} nós no core (${s.coreBytes}/2048 bytes).`,
          };
        }

        default:
          return { error: `Ação desconhecida: ${action}` };
      }
    } catch (err) {
      return { error: `Palace memory falhou: ${err.message}` };
    }
  },
};
