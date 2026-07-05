/**
 * Tool: navegador_assistido
 * Abre sites e pausa para login humano, sem guardar senha.
 */

import {
  cancelAssistedLogin,
  continueAfterHumanLogin,
  getPendingAssistedLogin,
  listAssistedSites,
  openAssistedSite,
} from '../../system/assistedBrowser.js';

export default {
  name: 'navegador_assistido',
  description: 'Abre sites de produção/pesquisa/IA no navegador padrão e, quando necessário, pausa para login humano. Nunca guarda senha nem tenta fazer login automaticamente. Use para Krea, Leonardo, Ideogram, Runway, ElevenLabs, Notion, YouTube Studio, CapCut e fluxos de canal dark que exigem conta.',
  parameters: {
    type: 'object',
    properties: {
      acao: {
        type: 'string',
        enum: ['abrir', 'continuar', 'cancelar', 'status', 'listar'],
        description: 'abrir=abre site e pode aguardar login; continuar=usuario terminou login; cancelar=cancela fluxo; status=mostra pendencia; listar=lista sites conhecidos',
      },
      site: {
        type: 'string',
        description: 'Nome conhecido ou URL. Ex: krea, leonardo, ideogram, runway, elevenlabs, notion, youtube_studio, https://site.com',
      },
      objetivo: {
        type: 'string',
        description: 'O que o Samuel pretende fazer depois do login. Ex: gerar imagens do pacote de video dark.',
      },
      requer_login: {
        type: 'boolean',
        description: 'Se true, registra estado aguardando login humano. Padrao true.',
      },
      session_id: {
        type: 'string',
        description: 'ID da sessão atual, injetado automaticamente.',
      },
    },
    required: ['acao', 'session_id'],
  },

  async execute({ acao, site, objetivo = '', requer_login = true, session_id }) {
    if (acao === 'listar') {
      return {
        success: true,
        sites: listAssistedSites(),
        message: 'Sites assistidos disponíveis por categoria: pesquisa, imagem, video, voz, edicao e publicacao.',
      };
    }

    if (acao === 'status') {
      const pending = getPendingAssistedLogin(session_id);
      return pending
        ? { success: true, pending, message: `Aguardando login humano em ${pending.url}. Quando terminar, diga "pronto".` }
        : { success: true, pending: null, message: 'Nenhum login assistido pendente nesta sessão.' };
    }

    if (acao === 'continuar') {
      return continueAfterHumanLogin(session_id);
    }

    if (acao === 'cancelar') {
      return cancelAssistedLogin(session_id);
    }

    if (acao === 'abrir') {
      if (!site) return { error: 'Informe o site ou URL para abrir.' };
      return openAssistedSite({ sessionId: session_id, site, objetivo, requerLogin: requer_login });
    }

    return { error: `Ação desconhecida: ${acao}.` };
  },
};
