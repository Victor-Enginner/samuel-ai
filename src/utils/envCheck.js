/**
 * envCheck — valida variáveis críticas do .env no boot e avisa sobre formatos
 * estranhos (ex.: OLLAMA_BASE_URL com /api/tags), evitando falhas silenciosas.
 * Não aborta o servidor — apenas registra avisos claros no log.
 */

import { logger } from '../monitor/logger.js';
import { readFileSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ENV_FILE  = join(__dirname, '..', '..', '.env');

// Detecta chaves duplicadas no .env (causam comportamento confuso — vence a 1ª, não a última)
function _findDuplicateKeys() {
  if (!existsSync(ENV_FILE)) return [];
  const seen = {}, dups = new Set();
  for (const line of readFileSync(ENV_FILE, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=/);
    if (!m) continue;
    if (seen[m[1]]) dups.add(m[1]);
    seen[m[1]] = true;
  }
  return [...dups];
}

export function validateEnv() {
  const warnings = [];
  const w = (m) => warnings.push(m);

  // Chaves duplicadas
  for (const k of _findDuplicateKeys())
    w(`Chave "${k}" aparece mais de uma vez no .env — só a primeira vale. Remova a duplicata.`);

  // OLLAMA_BASE_URL: deve ser origem (http://host:porta) ou .../v1 — NUNCA /api/...
  const ob = process.env.OLLAMA_BASE_URL;
  if (ob) {
    try {
      const u = new URL(ob);
      if (/\/api(\/|$)/.test(u.pathname))
        w(`OLLAMA_BASE_URL tem caminho "${u.pathname}" — deve ser só "http://host:porta" ou ".../v1". (Corrigido automaticamente em runtime, mas ajuste o .env.)`);
    } catch {
      w(`OLLAMA_BASE_URL não é uma URL válida: "${ob}"`);
    }
  }

  // URLs que precisam ser válidas
  for (const k of ['GEMINI_BASE_URL', 'ODYSSEUS_URL']) {
    const v = process.env[k];
    if (v) { try { new URL(v); } catch { w(`${k} não é uma URL válida: "${v}"`); } }
  }

  // Portas numéricas
  for (const k of ['PORT', 'HTTPS_PORT']) {
    if (process.env[k] && Number.isNaN(Number(process.env[k])))
      w(`${k} não é um número: "${process.env[k]}"`);
  }

  // Booleanos
  if (process.env.OLLAMA_FIRST && !/^(true|false)$/i.test(process.env.OLLAMA_FIRST.trim()))
    w(`OLLAMA_FIRST deve ser "true" ou "false": "${process.env.OLLAMA_FIRST}"`);

  // Ao menos um caminho LLM disponível (cloud OU local)
  const hasCloud = process.env.LLM_API_KEY || process.env.OPENROUTER_API_KEY
                 || process.env.GEMINI_API_KEY || process.env.MISTRAL_API_KEY;
  if (!hasCloud)
    w('Nenhuma API key de cloud (Groq/OpenRouter/Gemini/Mistral). O Samuel só funcionará se o Ollama estiver online.');

  if (warnings.length) {
    logger.warn('envcheck', `${warnings.length} aviso(s) de configuração no .env:`);
    warnings.forEach(m => logger.warn('envcheck', `  • ${m}`));
  } else {
    logger.info('envcheck', 'Configuração do .env validada ✓');
  }
  return warnings;
}
