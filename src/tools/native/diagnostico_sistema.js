/**
 * Tool: diagnostico_sistema
 * Diagnostico geral do Samuel: servidor, LLMs, Ollama, memoria, voz e tools.
 */

import { loadTools } from '../loader.js';
import { collectSystemDiagnostic } from '../../system/diagnostic.js';

export default {
  name: 'diagnostico_sistema',
  description: 'Faz um diagnostico completo do Samuel: servidor, portas, Ollama, providers LLM, banco SQLite, vozes TTS e tools carregadas. Use quando o usuario pedir diagnostico completo, checar se o Samuel esta funcionando ou entender por que algo esta offline.',
  parameters: {
    type: 'object',
    properties: {
      detalhado: {
        type: 'boolean',
        description: 'Se true, retorna o relatorio completo alem do resumo.',
      },
    },
    required: [],
  },

  async execute({ detalhado = false } = {}) {
    const tools = await loadTools();
    const report = await collectSystemDiagnostic({ tools });
    return detalhado
      ? { success: true, message: report.summary, report }
      : { success: true, message: report.summary, status: report.status, issues: report.issues };
  },
};
