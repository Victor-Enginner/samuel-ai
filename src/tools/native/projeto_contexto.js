/**
 * Tool: projeto_contexto
 * Gerencia projetos/contextos de trabalho.
 * "agora estou trabalhando no projeto Samuel AI"
 * "volte para o contexto pessoal"
 * "quais são meus projetos?"
 */

import { projects, sessionMeta } from '../../memory/index.js';

export default {
  name: 'projeto_contexto',
  description: 'Gerencia projetos e contextos de trabalho. Ativa, cria, lista ou desativa projetos para organizar fatos e histórico por contexto.',
  parameters: {
    type: 'object',
    properties: {
      acao: {
        type: 'string',
        enum: ['ativar', 'criar', 'listar', 'desativar', 'deletar', 'status'],
        description: 'ativar=muda para projeto, criar=novo projeto, listar=ver todos, desativar=volta ao geral, status=mostra ativo',
      },
      nome: {
        type: 'string',
        description: 'Nome do projeto. Obrigatório para ativar/criar/deletar.',
      },
      descricao: {
        type: 'string',
        description: 'Descrição do projeto (opcional).',
      },
      session_id: {
        type: 'string',
        description: 'ID da sessão atual (injetado automaticamente).',
      },
    },
    required: ['acao'],
  },

  async execute({ acao, nome, descricao = '', session_id }) {
    switch (acao) {

      case 'status': {
        const active = projects.getActive();
        if (!active) return { success: true, message: 'Nenhum projeto ativo. Contexto geral.' };
        const fatos = projects.getFacts(active.id);
        return {
          success: true,
          projeto: active.name,
          descricao: active.description,
          fatos: fatos.length,
          message: `Projeto ativo: "${active.name}"${active.description ? ` — ${active.description}` : ''}. ${fatos.length} fato(s) registrado(s).`,
        };
      }

      case 'listar': {
        const lista = projects.list();
        if (lista.length === 0) return { success: true, message: 'Nenhum projeto criado ainda.', projetos: [] };
        const resumo = lista.map(p =>
          `${p.active ? '● ' : '○ '}${p.name}${p.description ? ': ' + p.description : ''}`
        ).join('\n');
        return { success: true, projetos: lista, message: `Projetos:\n${resumo}` };
      }

      case 'criar': {
        if (!nome) return { error: 'Informe o nome do projeto.' };
        const id = projects.upsert(nome, descricao);
        return { success: true, id, message: `Projeto "${nome}" criado. Para ativar, diga "trabalhar no projeto ${nome}".` };
      }

      case 'ativar': {
        if (!nome) return { error: 'Informe o nome do projeto.' };
        // Cria se não existir
        projects.upsert(nome, descricao);
        const active = projects.activate(nome);
        // Associa sessão ao projeto
        if (session_id && active) sessionMeta.setProject(session_id, active.id);
        return {
          success: true,
          projeto: active?.name,
          message: `Contexto alterado para o projeto "${nome}". Fatos e memória deste projeto estão ativos.`,
        };
      }

      case 'desativar': {
        const wasActive = projects.getActive();
        projects.deactivate();
        return {
          success: true,
          message: wasActive
            ? `Projeto "${wasActive.name}" desativado. Voltando ao contexto geral.`
            : 'Nenhum projeto estava ativo.',
        };
      }

      case 'deletar': {
        if (!nome) return { error: 'Informe o nome do projeto a deletar.' };
        const ok = projects.delete(nome);
        return ok
          ? { success: true, message: `Projeto "${nome}" e seus fatos foram removidos.` }
          : { error: `Projeto "${nome}" não encontrado.` };
      }

      default:
        return { error: `Ação desconhecida: "${acao}"` };
    }
  },
};
