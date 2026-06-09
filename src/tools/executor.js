/**
 * Tool Executor — Executa tools com retry + self-healing automático
 */

import { healSkill, isHealable } from './healer.js';

const MAX_RETRIES = 3;
const TIMEOUT_MS = 30000;

/**
 * Executa uma tool pelo nome com retry automático
 * @param {string} toolName - Nome da tool
 * @param {Object} args - Argumentos para a tool
 * @param {Array} tools - Lista de tools disponíveis
 */
export async function executeTool(toolName, args, tools) {
  const tool = tools.find(t => t.name === toolName);

  if (!tool) {
    return { error: `Tool "${toolName}" não encontrada.` };
  }

  let lastError;

  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      // Executa com timeout
      const result = await Promise.race([
        tool.execute(args),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error(`Timeout após ${TIMEOUT_MS}ms`)), TIMEOUT_MS)
        ),
      ]);

      // Resultado com { error } é tratado como falha para permitir self-healing
      if (result?.error) {
        throw new Error(result.error);
      }

      return result;
    } catch (err) {
      lastError = err;
      if (attempt < MAX_RETRIES) {
        console.warn(`  [executor] Tool ${toolName} falhou (tentativa ${attempt}/${MAX_RETRIES}): ${err.message}`);
        await sleep(500 * attempt); // backoff
      }
    }
  }

  // Self-healing: se for python_skill com arquivo conhecido, tenta auto-corrigir
  if (isHealable(toolName, args)) {
    const { result, healed } = await healSkill(args.skill, args.args || {}, lastError?.message || 'Erro desconhecido');
    if (healed) return result;
  }

  return { error: `Tool "${toolName}" falhou após ${MAX_RETRIES} tentativas: ${lastError?.message}` };
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}
