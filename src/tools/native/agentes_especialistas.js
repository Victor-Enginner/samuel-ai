/**
 * Tool: agentes_especialistas
 * Executa os especialistas internos do Samuel para planejar uma entrega.
 */

import {
  listInternalSpecialists,
  runInternalSpecialist,
  runInternalWorkflow,
} from '../../system/internalAgents.js';

export default {
  name: 'agentes_especialistas',
  description: 'Aciona especialistas internos do Samuel: pesquisador, roteirista, diretor_visual, editor_assistente, revisor e publicador. Use para planejar produção de vídeo/canal dark, pesquisa, roteiro, prompts visuais, checklist de edição, revisão e publicação manual.',
  parameters: {
    type: 'object',
    properties: {
      acao: {
        type: 'string',
        enum: ['listar', 'executar', 'especialista'],
        description: 'listar=mostra especialistas; executar=roda workflow completo; especialista=roda um especialista específico.',
      },
      especialista: {
        type: 'string',
        enum: ['pesquisador', 'roteirista', 'diretor_visual', 'editor_assistente', 'revisor', 'publicador'],
        description: 'Especialista específico para acao=especialista.',
      },
      tema: {
        type: 'string',
        description: 'Tema central. Ex: misterios do oceano, tecnologia assustadora.',
      },
      nicho: {
        type: 'string',
        description: 'Nicho do canal ou projeto.',
      },
      plataforma: {
        type: 'string',
        description: 'Plataforma alvo: shorts, youtube, reels, tiktok.',
      },
      duracao_segundos: {
        type: 'number',
        description: 'Duração alvo em segundos.',
      },
      estilo: {
        type: 'string',
        description: 'Estilo visual/narrativo.',
      },
      tom: {
        type: 'string',
        description: 'Tom da narração.',
      },
    },
    required: ['acao'],
  },

  async execute(args = {}) {
    const acao = args.acao || 'executar';

    if (acao === 'listar') {
      const specialists = listInternalSpecialists();
      return {
        success: true,
        specialists,
        message: `Especialistas internos: ${specialists.map(s => s.title).join(', ')}.`,
      };
    }

    if (acao === 'especialista') {
      if (!args.especialista) return { error: 'Informe o especialista.' };
      const step = runInternalSpecialist(args.especialista, args);
      return step
        ? { success: true, ...step, message: `${step.specialist.title}: ${step.specialist.goal}` }
        : { error: `Especialista não encontrado: ${args.especialista}` };
    }

    const workflow = runInternalWorkflow(args);
    return {
      success: true,
      workflow,
      message: workflow.summary,
    };
  },
};
