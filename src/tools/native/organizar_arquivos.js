/**
 * Tool: organizar_arquivos
 * Organiza uma pasta (Downloads, Desktop, Documentos…) em subpastas por tipo ou por mês — com plano, aprovação e desfazer.
 * Fluxo obrigatório: planejar (não move nada) → mostrar o plano ao usuário → aplicar (pede aprovação) → desfazer se quiser.
 */
import { planejar, aplicar, desfazer } from '../../system/fileOrganizer.js';

export default {
  name: 'organizar_arquivos',
  description:
    'Organiza arquivos de uma pasta do usuário em subpastas por TIPO (Imagens, Videos, Documentos…) ou por MÊS, com segurança: ' +
    'primeiro action=planejar (só mostra o que faria; não move nada), depois action=aplicar com o plano_id (exige aprovação do usuário), e action=desfazer para reverter. ' +
    'Nunca apaga nem sobrescreve, ignora atalhos/arquivos recentes/pastas de projeto e recusa pastas de sistema. Apresente o plano ao usuário ANTES de aplicar.',
  parameters: {
    type: 'object',
    properties: {
      action: { type: 'string', enum: ['planejar', 'aplicar', 'desfazer'], description: 'planejar = simula; aplicar = executa um plano existente; desfazer = reverte um plano aplicado' },
      pasta: { type: 'string', description: 'Para planejar: "downloads", "desktop", "documentos"… ou caminho dentro do usuário' },
      modo: { type: 'string', enum: ['por_tipo', 'por_mes'], description: 'Como agrupar (padrão por_tipo)' },
      plano_id: { type: 'string', description: 'Para aplicar/desfazer: o id devolvido por planejar' },
    },
    required: ['action'],
  },

  async execute({ action = 'planejar', pasta, modo = 'por_tipo', plano_id } = {}) {
    try {
      if (action === 'planejar') {
        const p = planejar(pasta, { modo });
        return {
          sucesso: true,
          acao: 'planejar',
          nada_foi_movido: true,
          plano_id: p.id,
          pasta: p.pasta,
          modo: p.modo,
          total_a_mover: p.moves.length,
          por_categoria: p.resumo,
          amostra: p.moves.slice(0, 12).map((m) => ({ de: m.de, para: m.para })),
          ignorados: p.ignorados.slice(0, 12),
          total_ignorados: p.ignorados.length,
          proximo_passo: p.moves.length ? 'Mostre este plano ao usuário e, se ele confirmar, chame action=aplicar com este plano_id.' : 'Nada a organizar nesta pasta.',
        };
      }
      if (action === 'aplicar') {
        if (!plano_id) return { sucesso: false, error: 'informe plano_id (rode planejar antes)' };
        const r = aplicar(plano_id);
        return { sucesso: true, verificado: true, acao: 'aplicar', ...r, desfazer: `action=desfazer com plano_id=${plano_id}` };
      }
      if (action === 'desfazer') {
        if (!plano_id) return { sucesso: false, error: 'informe plano_id' };
        return { sucesso: true, acao: 'desfazer', ...desfazer(plano_id) };
      }
      return { sucesso: false, error: `action desconhecida: ${action}` };
    } catch (e) {
      return { sucesso: false, error: e.message };
    }
  },
};
