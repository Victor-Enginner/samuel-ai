/**
 * Tool: apps_externas
 * Controla os programas externos integrados ao Samuel: MoneyPrinter, Open Generative AI, Open Higgsfield AI,
 * Open Notebook e MiniMax CLI. Ciclo de vida verificado (status/iniciar/parar/instalar/abrir) — ver system/externalApps.js.
 */
import { listarApps, statusApp, iniciarApp, pararApp, instalarApp, abrirApp } from '../../system/externalApps.js';

export default {
  name: 'apps_externas',
  description:
    'Gerencia os programas externos do Samuel: moneyprinter (Shorts automáticos), open-generative-ai e open-higgsfield-ai (estúdios de imagem/vídeo sobre a MuAPI), open-notebook (alternativa ao NotebookLM, exige Docker) e minimax-cli (mmx, exige plano pago). ' +
    'Ações: listar (visão geral e bloqueios), status (um app), iniciar (só diz "rodando" depois de a URL responder), parar (só encerra o que o Samuel iniciou), instalar (passos fixos; npm sempre com --ignore-scripts; exige aprovação), abrir (abre a interface no navegador). ' +
    'Nunca invente ids: use listar. Para gerar vídeo no MoneyPrinter use a tool `moneyprinter`; para o mmx use `minimax_cli`.',
  parameters: {
    type: 'object',
    properties: {
      action: { type: 'string', enum: ['listar', 'status', 'iniciar', 'parar', 'instalar', 'abrir'], description: 'O que fazer' },
      id: { type: 'string', description: 'id do app (moneyprinter, open-generative-ai, open-higgsfield-ai, open-notebook, minimax-cli)' },
    },
    required: ['action'],
  },
  timeoutMs: (a) => (a?.action === 'instalar' ? 16 * 60_000 : a?.action === 'iniciar' ? 200_000 : 60_000),

  async execute({ action = 'listar', id } = {}) {
    try {
      if (action === 'listar') return { sucesso: true, apps: await listarApps() };
      if (!id) return { sucesso: false, error: 'informe o id do app (use action=listar)' };
      switch (action) {
        case 'status': return { sucesso: true, ...(await statusApp(id)) };
        case 'iniciar': return await iniciarApp(id);
        case 'parar': return await pararApp(id);
        case 'instalar': return await instalarApp(id);
        case 'abrir': return await abrirApp(id);
        default: return { sucesso: false, error: `action desconhecida: ${action}` };
      }
    } catch (e) {
      return { sucesso: false, error: e.message };
    }
  },
};
