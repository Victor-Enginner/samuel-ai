/**
 * Tool: diagnostico_modelos
 * Relata o desempenho dos modelos de IA do Samuel — quais estão mais rápidos,
 * latência por tarefa, modo de roteamento. Usa os dados REAIS medidos no router.
 *
 * "qual modelo está mais rápido?" / "como estão os tempos?" / "diagnóstico"
 */

import { getModelStats, getProfileStats, getOllamaStatus, getLatencyHistory } from '../../llm/router.js';

const TASK_PT = {
  fast: 'conversa', simple: 'conversa', tools: 'comandos',
  complex: 'tarefas longas', reasoning: 'raciocínio', code: 'código', vision: 'visão',
};
const MODE_PT = { hybrid: 'modo híbrido', local: 'modo local', cloud: 'modo nuvem' };
const _s = (ms) => (ms / 1000).toFixed(1);

// Monta o resumo falado em PT-BR a partir dos dados reais do router.
export function buildDiagnosticSummary() {
  const ollama = getOllamaStatus();
  const models = getModelStats();
  const byTask = getProfileStats();
  const lat    = getLatencyHistory();

  const parts = [];
  parts.push(`Estou em ${MODE_PT[ollama.mode] || ollama.mode}. Ollama ${ollama.healthy ? 'online' : 'offline'}.`);

  if (!models.models.length) {
    parts.push('Ainda não tenho medições suficientes. Me use mais um pouco e eu comparo os modelos pra você.');
    return parts.join(' ');
  }

  const f = models.models[0];
  parts.push(`O mais rápido até agora é o ${f.model}, com média de ${_s(f.avg)} segundos.`);

  const bits = byTask.slice(0, 3).map(t => {
    const best = t.models[0];
    return `pra ${TASK_PT[t.profile] || t.profile}, ${best.model} em ${_s(best.avg)} segundos`;
  });
  if (bits.length) parts.push('Por tarefa: ' + bits.join('; ') + '.');

  if (lat.avg) parts.push(`Minha latência média recente é de ${_s(lat.avg)} segundos.`);

  return parts.join(' ');
}

export default {
  name: 'diagnostico_modelos',
  description: 'Relata o desempenho dos modelos de IA: quais estão mais rápidos, latência por tarefa e modo de roteamento. Use quando o usuário perguntar sobre velocidade/desempenho dos modelos, "qual modelo está mais rápido", "como estão os tempos", "diagnóstico de desempenho".',
  parameters: { type: 'object', properties: {}, required: [] },
  async execute() {
    return { success: true, message: buildDiagnosticSummary() };
  },
};
