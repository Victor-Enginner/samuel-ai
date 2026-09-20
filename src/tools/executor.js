/**
 * Tool Executor — Executa tools com retry + self-healing automático
 */

import { healSkill, isHealable } from './healer.js';
import { validateToolArgs } from './catalog.js';
import { autoRepairArgs, diagnoseAndSelfHeal } from './selfHealing.js';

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

async function runWithTimeout(operation, timeoutMs) {
  let timer;
  const controller = new AbortController();
  try {
    return await Promise.race([
      operation(controller.signal),
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          controller.abort(new Error(`Timeout após ${timeoutMs}ms`));
          reject(new Error(`Timeout após ${timeoutMs}ms`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Executa uma tool pelo nome com retry automático e self-healing
 * @param {string} toolName - Nome da tool
 * @param {Object} args - Argumentos para a tool
 * @param {Array} tools - Lista de tools disponíveis
 * @param {Object} [extraContext] - Contexto extra repassado à tool (ex: onProgress para mídia)
 */
export async function executeTool(toolName, args, tools, extraContext = {}) {
  const tool = tools.find(t => t.name === toolName);

  if (!tool) {
    return { error: `Tool "${toolName}" não encontrada.` };
  }

  // Auto-reparo de argumentos (Pipeline 16: Self-Correction)
  let currentArgs = args || {};
  let validation = validateToolArgs(tool, currentArgs);
  if (!validation.ok) {
    const repaired = autoRepairArgs(tool, currentArgs);
    const retryValidation = validateToolArgs(tool, repaired);
    if (retryValidation.ok) {
      console.log(`  [executor] 🩹 Argumentos auto-reparados para "${toolName}":`, repaired);
      currentArgs = repaired;
      validation = retryValidation;
    } else {
      return {
        error: `Argumentos inválidos para "${toolName}": ${validation.errors.join(' ')}`,
        validationErrors: validation.errors,
      };
    }
  }

  let lastError;
  let maxRetries = MAX_RETRIES;

  // Tools podem declarar o próprio teto (ex.: python_skill com system_audit ~25s);
  // senão vale o teto global de 30s
  let timeoutMs = TIMEOUT_MS;
  try {
    if (typeof tool.timeoutMs === 'function')    timeoutMs = tool.timeoutMs(currentArgs) || TIMEOUT_MS;
    else if (typeof tool.timeoutMs === 'number') timeoutMs = tool.timeoutMs;
  } catch { /* mantém o padrão */ }
  try {
    const configured = typeof tool.maxRetries === 'function' ? tool.maxRetries(currentArgs) : tool.maxRetries;
    if (Number.isInteger(configured)) maxRetries = Math.min(MAX_RETRIES, Math.max(1, configured));
  } catch { /* mantém o padrão */ }

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      // Executa com timeout (contexto carrega signal + callbacks extras como onProgress)
      const result = await runWithTimeout(signal => tool.execute(currentArgs, { signal, ...extraContext }), timeoutMs);

      // Resultado com { error } é tratado como falha para permitir self-healing
      if (result?.error) {
        const message = typeof result.error === 'string'
          ? result.error
          : (result.message || `A ferramenta ${toolName} não conseguiu concluir a operação.`);
        const e = new Error(message);
        e.timedOut = !!result.timedOut;
        throw e;
      }

      return result;
    } catch (err) {
      lastError = err;

      // Timeout é erro de TEMPO, não de código: re-tentar só repete a espera
      if (err.timedOut || /^Timeout após/.test(err.message)) {
        console.warn(`  [executor] Tool ${toolName} excedeu o tempo limite — sem retry/healer.`);
        return { error: err.message };
      }

      if (attempt < maxRetries) {
        console.warn(`  [executor] Tool ${toolName} falhou (tentativa ${attempt}/${maxRetries}): ${err.message}`);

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

  // Pipeline 16: Centralized Self-Healing Loop
  const healAttempt = await diagnoseAndSelfHeal(toolName, currentArgs, lastError, tools);
  if (healAttempt.healed) {
    console.log(`  [executor] ✅ Tool "${toolName}" recuperada via self-healing (${healAttempt.strategy})!`);
    return healAttempt.result;
  }

  return { error: `Tool "${toolName}" falhou após ${maxRetries} tentativa${maxRetries === 1 ? '' : 's'}: ${lastError?.message}` };
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}
