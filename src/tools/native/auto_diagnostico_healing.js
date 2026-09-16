/**
 * Native Tool: auto_diagnostico_healing
 * Pipeline 16: Self-Correction & Self-Healing Loop
 * Executa auditorias de integridade do runtime do Samuel AI e aplica autocura.
 */

import { runSystemHealthCheckAndHeal } from '../selfHealing.js';

export default {
  name: 'auto_diagnostico_healing',
  description: 'Audita e aplica autocorreção proativa no Samuel AI: verifica interpretador Python, banco SQLite, Git, integridade de skills e remove travas temporárias.',
  parameters: {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        enum: ['diagnostico_geral', 'reparar_sistema', 'status_saude'],
        description: 'Ação de diagnóstico ou autocura a executar'
      }
    },
    required: ['action']
  },

  async execute({ action = 'status_saude' }) {
    try {
      const health = await runSystemHealthCheckAndHeal();

      if (action === 'status_saude') {
        const issues = health.checks.filter(c => c.status !== 'OK').length;
        return {
          success: true,
          score: health.score,
          status: health.status,
          resumo: `Saúde do sistema: ${health.score}/100 (${health.status}). ${issues === 0 ? 'Todos os subsistemas operando nominalmente.' : `${issues} subsistema(s) com ressalvas.`}`,
          fixes: health.fixesApplied
        };
      }

      if (action === 'reparar_sistema') {
        return {
          success: true,
          score: health.score,
          status: health.status,
          fixesApplied: health.fixesApplied,
          resumo: health.fixesApplied.length > 0
            ? `Autocura concluída com sucesso: ${health.fixesApplied.join('; ')}`
            : 'Sistema auditado. Nenhuma anomalia crítica ou arquivo corrompido exigiu reparo imediato.'
        };
      }

      // diagnostico_geral
      return {
        success: true,
        ...health
      };
    } catch (err) {
      return {
        error: `Falha ao executar rotina de auto-diagnóstico: ${err.message}`
      };
    }
  }
};
