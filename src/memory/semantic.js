/**
 * Samuel AI — Semantic Memory (ChromaDB)
 * Busca semântica sobre conversas, fatos e documentos indexados.
 */

import { execFile }     from 'child_process';
import { promisify }    from 'util';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { exec }          from 'child_process';

const execAsync     = promisify(exec);
const execFileAsync = promisify(execFile);
const __dirname = dirname(fileURLToPath(import.meta.url));
const PY_SCRIPT = join(__dirname, 'vector_store.py');

let _python = null;
async function findPython() {
  if (_python) return _python;
  for (const cmd of ['py', 'python', 'python3']) {
    try { await execAsync(`${cmd} --version`); _python = cmd; return cmd; } catch { /**/ }
  }
  return null;
}

async function runStore(args) {
  const py = await findPython();
  if (!py) throw new Error('Python não encontrado');
  // Usa execFile para passar args diretamente sem passar pelo shell (evita corrupção de JSON no Windows)
  const { stdout } = await execFileAsync(py, [PY_SCRIPT, ...args.map(String)], { timeout: 15000 });
  return JSON.parse(stdout.trim());
}

/**
 * Indexa um texto na coleção especificada.
 * @param {string} collection  - 'conversations' | 'facts' | 'documents'
 * @param {string} id          - ID único do documento
 * @param {string} text        - Conteúdo a indexar
 * @param {object} metadata    - Metadados opcionais (ex: { session_id, timestamp })
 */
export async function semanticAdd(collection, id, text, metadata = {}) {
  try {
    return await runStore(['add', collection, id, text, JSON.stringify(metadata)]);
  } catch (err) {
    console.warn('[SemanticMemory] add falhou:', err.message?.slice(0, 80));
    return null;
  }
}

/**
 * Busca semântica — retorna os N documentos mais próximos da query.
 * @param {string} collection
 * @param {string} query
 * @param {number} n
 * @returns {Array<{text, meta, score}>}
 */
export async function semanticSearch(collection, query, n = 5) {
  try {
    const result = await runStore(['search', collection, query, String(n)]);
    return result.hits || [];
  } catch (err) {
    console.warn('[SemanticMemory] search falhou:', err.message?.slice(0, 80));
    return [];
  }
}

/**
 * Remove um documento da coleção.
 */
export async function semanticDelete(collection, id) {
  try {
    return await runStore(['delete', collection, id]);
  } catch (err) {
    console.warn('[SemanticMemory] delete falhou:', err.message?.slice(0, 80));
    return null;
  }
}

/**
 * Conta documentos em uma coleção.
 */
export async function semanticCount(collection) {
  try {
    const result = await runStore(['count', collection]);
    return result.count || 0;
  } catch (err) {
    return 0;
  }
}
