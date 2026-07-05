/**
 * Tool: auditoria_pipeline
 * Consulta a trilha de auditoria das execucoes recentes do pipeline.
 */

import {
  getLatestRunAudit,
  getRunAudit,
  listRunAudits,
  summarizeRunAudit,
} from '../../system/runAudit.js';

export default {
  name: 'auditoria_pipeline',
  description: 'Mostra por que o Samuel respondeu ou executou algo: estágios do pipeline, decisão do arbiter, cache, tools usadas, tempo por etapa e erro se houve. Use quando o usuário perguntar "por que você fez isso?", "o que aconteceu no pipeline?", "qual estágio rodou?" ou quiser diagnosticar a última resposta.',
  parameters: {
    type: 'object',
    properties: {
      acao: {
        type: 'string',
        enum: ['ultima', 'listar', 'detalhar'],
        description: 'ultima=mostra a ultima execucao; listar=lista recentes; detalhar=busca por id',
      },
      session_id: {
        type: 'string',
        description: 'ID da sessão atual, injetado automaticamente.',
      },
      id: {
        type: 'string',
        description: 'ID da execução para detalhar.',
      },
      limite: {
        type: 'number',
        description: 'Quantidade de execuções ao listar.',
      },
    },
    required: ['acao'],
  },

  async execute({ acao = 'ultima', session_id, id, limite = 10 } = {}) {
    if (acao === 'listar') {
      const runs = listRunAudits({ sessionId: session_id || null, limit: limite });
      return {
        success: true,
        runs,
        message: runs.length
          ? `Encontrei ${runs.length} execução(ões) recentes. Última: ${summarizeRunAudit(runs[0])}`
          : 'Nenhuma execução auditada ainda.',
      };
    }

    if (acao === 'detalhar') {
      if (!id) return { error: 'Informe o id da execução.' };
      const run = getRunAudit(id);
      return run
        ? { success: true, run, message: summarizeRunAudit(run) }
        : { error: `Execução não encontrada: ${id}` };
    }

    const run = getLatestRunAudit(session_id || null);
    return run
      ? { success: true, run, message: summarizeRunAudit(run) }
      : { success: true, run: null, message: 'Nenhuma execução auditada ainda.' };
  },
};
