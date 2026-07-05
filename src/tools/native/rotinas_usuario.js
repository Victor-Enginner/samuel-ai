/**
 * Tool: rotinas_usuario
 * Gerencia rotinas nomeadas do usuario com confirmacao antes da execucao.
 */

import {
  deleteRoutine,
  getAllRoutines,
  getRoutine,
  setRoutine,
} from '../../pipeline/userMacros.js';

export default {
  name: 'rotinas_usuario',
  description: 'Cria, lista, detalha, prepara ou remove rotinas do usuário, como "modo canal dark", "modo estudo" ou "modo produção". A execução real deve ser confirmada pelo usuário antes de abrir sites, apps ou executar ações externas.',
  parameters: {
    type: 'object',
    properties: {
      acao: {
        type: 'string',
        enum: ['criar', 'listar', 'detalhar', 'preparar', 'remover'],
        description: 'Ação desejada.',
      },
      nome: {
        type: 'string',
        description: 'Nome da rotina. Ex: canal dark, estudo, produção.',
      },
      comando: {
        type: 'string',
        description: 'Comando/frase que descreve os passos. Ex: abre notion, youtube e capcut em janelas separadas.',
      },
      descricao: {
        type: 'string',
        description: 'Descrição curta da rotina.',
      },
    },
    required: ['acao'],
  },

  async execute({ acao, nome, comando, descricao } = {}) {
    if (acao === 'listar') {
      const routines = getAllRoutines();
      return {
        success: true,
        routines,
        message: Object.keys(routines).length
          ? `Rotinas disponíveis: ${Object.keys(routines).join(', ')}.`
          : 'Ainda não há rotinas salvas.',
      };
    }

    if (!nome) return { error: 'Informe o nome da rotina.' };

    if (acao === 'criar') {
      if (!comando) return { error: 'Informe o comando da rotina.' };
      const phrase = /\b(abr|fech|pesquis|busc|execut|rod|inici|abre)\w*/i.test(comando)
        ? comando
        : `abre ${comando}`;
      const routine = setRoutine(nome, phrase, { description: descricao });
      return {
        success: true,
        routine,
        message: `Rotina "${routine.name}" salva. Para usar, diga "ativa rotina ${routine.name}" ou "modo ${routine.name}".`,
      };
    }

    if (acao === 'remover') {
      const ok = deleteRoutine(nome);
      return ok
        ? { success: true, message: `Rotina "${nome}" removida.` }
        : { success: false, message: `Rotina "${nome}" não encontrada.` };
    }

    const routine = getRoutine(nome);
    if (!routine) {
      return {
        success: false,
        message: `Não encontrei a rotina "${nome}". Rotinas disponíveis: ${Object.keys(getAllRoutines()).join(', ') || 'nenhuma'}.`,
      };
    }

    if (acao === 'detalhar') {
      return { success: true, routine, message: `Rotina "${routine.name}": ${routine.phrase}` };
    }

    if (acao === 'preparar') {
      return {
        success: true,
        routine,
        needsConfirmation: true,
        message: `Preparei a rotina "${routine.name}". Vou executar: ${routine.phrase}. Diga "sim" para confirmar.`,
      };
    }

    return { error: `Ação "${acao}" não reconhecida.` };
  },
};
