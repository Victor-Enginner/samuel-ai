/**
 * Tool: dev_projeto_analisar
 * Analisa uma pasta de projeto antes de editar/codar.
 */

import { analyzeDevProject } from '../../system/devProject.js';

export default {
  name: 'dev_projeto_analisar',
  description: 'Analisa uma pasta de projeto como um desenvolvedor profissional antes de editar: detecta stack, scripts, testes, arquivos grandes, git dirty, riscos e comandos de validação. Use antes de codar, refatorar, corrigir bug ou pedir ao agente codar/openclaude para alterar arquivos.',
  parameters: {
    type: 'object',
    properties: {
      pasta: {
        type: 'string',
        description: 'Caminho da pasta do projeto. Se omitido, usa a pasta atual do Samuel.',
      },
      detalhado: {
        type: 'boolean',
        description: 'Se true, retorna o relatório completo. Se false, retorna resumo e comandos.',
      },
    },
    required: [],
  },

  async execute({ pasta, detalhado = false } = {}) {
    const report = await analyzeDevProject({ pasta });
    if (!report.ok) return { error: report.error };

    const resumo = [
      report.message,
      report.validationCommands.length
        ? `Validações sugeridas: ${report.validationCommands.join('; ')}.`
        : 'Nenhuma validação automática óbvia detectada.',
    ].join(' ');

    return detalhado
      ? { success: true, message: resumo, report }
      : {
          success: true,
          message: resumo,
          root: report.root,
          filesCount: report.filesCount,
          stack: report.stack,
          risks: report.risks,
          validationCommands: report.validationCommands,
        };
  },
};
