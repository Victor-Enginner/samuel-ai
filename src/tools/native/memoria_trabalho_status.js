/**
 * Tool: memoria_trabalho_status
 * Mostra o estado da memoria de trabalho da sessao atual.
 */

import { getWorkingMemorySnapshot } from '../../system/workingMemory.js';

export default {
  name: 'memoria_trabalho_status',
  description: 'Mostra o estado da memoria de trabalho da conversa atual: quantas mensagens recentes entram no prompt, se existe resumo rolante e o que esta salvo nesta sessao. Use quando o usuario perguntar o que o Samuel lembra da conversa atual, contexto atual ou memoria de trabalho.',
  parameters: {
    type: 'object',
    properties: {
      session_id: {
        type: 'string',
        description: 'ID da sessao atual. Injetado automaticamente quando disponivel.',
      },
      incluir_mensagens: {
        type: 'boolean',
        description: 'Se true, inclui as mensagens recentes no retorno estruturado.',
      },
    },
    required: ['session_id'],
  },

  async execute({ session_id, incluir_mensagens = false }) {
    const snapshot = getWorkingMemorySnapshot(session_id, { includeMessages: incluir_mensagens });
    if (!snapshot.ok) return { error: snapshot.error };

    const summary = snapshot.rollingSummary
      ? `\nResumo rolante: ${snapshot.rollingSummary}`
      : '';

    return {
      success: true,
      message: `${snapshot.message}${summary}`,
      memory: snapshot,
    };
  },
};
