/**
 * Tool: modo_operacao
 * Controla os modos do Samuel OS por sessão.
 */

import {
  clearSessionMode,
  getSessionMode,
  listModes,
  modeStatus,
  setSessionMode,
} from '../../system/operationModes.js';

export default {
  name: 'modo_operacao',
  description: 'Lista, ativa, mostra status ou sai dos modos de operação do Samuel OS: chat, desenvolvedor, canal_dark, pesquisa, estudo, diagnostico e trabalho. Use quando o usuário pedir para entrar/sair de um modo ou perguntar o modo ativo.',
  parameters: {
    type: 'object',
    properties: {
      acao: {
        type: 'string',
        enum: ['listar', 'ativar', 'status', 'sair'],
        description: 'Ação desejada.',
      },
      modo: {
        type: 'string',
        enum: ['chat', 'desenvolvedor', 'canal_dark', 'pesquisa', 'estudo', 'diagnostico', 'trabalho'],
        description: 'Modo para ativar.',
      },
      session_id: {
        type: 'string',
        description: 'ID da sessão atual, injetado automaticamente.',
      },
    },
    required: ['acao'],
  },

  async execute({ acao = 'status', modo, session_id = 'default' } = {}) {
    if (acao === 'listar') {
      const modes = listModes();
      return {
        success: true,
        modes,
        message: `Modos disponíveis: ${modes.map(m => m.id).join(', ')}.`,
      };
    }

    if (acao === 'sair') {
      const active = clearSessionMode(session_id);
      return {
        success: true,
        active,
        message: 'Voltei para o modo chat normal.',
      };
    }

    if (acao === 'ativar') {
      if (!modo) return { error: 'Informe o modo para ativar.' };
      const active = setSessionMode(session_id, modo);
      if (!active) {
        return {
          success: false,
          message: `Modo "${modo}" não encontrado. Modos: ${listModes().map(m => m.id).join(', ')}.`,
        };
      }
      return {
        success: true,
        active,
        message: `Modo ${active.label} ativado. ${active.description}`,
      };
    }

    const active = getSessionMode(session_id);
    return {
      success: true,
      ...modeStatus(session_id),
      message: `Modo ativo: ${active.label}.`,
    };
  },
};
