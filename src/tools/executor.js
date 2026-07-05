/**
 * Tool Executor — Executa tools com retry + self-healing automático
 */

import { healSkill, isHealable } from './healer.js';
import { validateToolArgs } from './catalog.js';

const MAX_RETRIES = 3;
const TIMEOUT_MS = 30000;

// Campos de texto que podem ser encurtados se causarem erro de "query muito longa"
const QUERY_FIELDS = ['query', 'q', 'search', 'term', 'text'];
const LONG_QUERY_ERROR = /too long|muito longo|query.*limit|term.*long|string.*long/i;

/**
 * Encurta campos de texto longos para uma segunda tentativa.
 * Corta a string pela metade e remove a última palavra incompleta.
 */
function shortenArgs(args) {
  const shortened = { ...args };
  for (const field of QUERY_FIELDS) {
    if (typeof shortened[field] === 'string' && shortened[field].length > 80) {
      const half = shortened[field].slice(0, Math.ceil(shortened[field].length / 2));
      // Garante que não termina no meio de uma palavra
      shortened[field] = half.replace(/\s+\S*$/, '').trim();
    }
  }
  return shortened;
}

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

  const validation = validateToolArgs(tool, args || {});
  if (!validation.ok) {
    return {
      error: `Argumentos inválidos para "${toolName}": ${validation.errors.join(' ')}`,
      validationErrors: validation.errors,
    };
  }

  let lastError;
  let currentArgs = args;

  // Tools podem declarar o próprio teto (ex.: python_skill com system_audit ~25s);
  // senão vale o teto global de 30s
  let timeoutMs = TIMEOUT_MS;
  try {
    if (typeof tool.timeoutMs === 'function')    timeoutMs = tool.timeoutMs(args) || TIMEOUT_MS;
    else if (typeof tool.timeoutMs === 'number') timeoutMs = tool.timeoutMs;
  } catch { /* mantém o padrão */ }

  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      // Executa com timeout
      const result = await Promise.race([
        tool.execute(currentArgs),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error(`Timeout após ${timeoutMs}ms`)), timeoutMs)
        ),
      ]);

      // Resultado com { error } é tratado como falha para permitir self-healing
      if (result?.error) {
        const e = new Error(result.error);
        e.timedOut = !!result.timedOut;
        throw e;
      }

      return result;
    } catch (err) {
      lastError = err;

      // Timeout é erro de TEMPO, não de código: re-tentar só repete a espera
      // (3x15s = 45s perdidos) e o healer "consertaria" uma skill saudável.
      if (err.timedOut || /^Timeout após/.test(err.message)) {
        console.warn(`  [executor] Tool ${toolName} excedeu o tempo limite — sem retry/healer.`);
        return { error: err.message };
      }

      if (attempt < MAX_RETRIES) {
        console.warn(`  [executor] Tool ${toolName} falhou (tentativa ${attempt}/${MAX_RETRIES}): ${err.message}`);

        // Se o erro sugere query longa, encurta os parâmetros na próxima tentativa
        if (LONG_QUERY_ERROR.test(err.message)) {
          const shortened = shortenArgs(currentArgs);
          if (JSON.stringify(shortened) !== JSON.stringify(currentArgs)) {
            console.warn(`  [executor] encurtando argumentos para re-tentativa...`);
            currentArgs = shortened;
          }
        }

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
