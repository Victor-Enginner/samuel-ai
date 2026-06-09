/**
 * Carrega ou gera certificado SSL para HTTPS local
 */
import { execSync }                                          from 'child_process';
import { existsSync, readFileSync, mkdirSync }               from 'fs';
import { join, dirname }                                     from 'path';
import { fileURLToPath }                                     from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT      = join(__dirname, '..', '..');
const CERT_DIR  = join(ROOT, 'data', 'cert');
const CERT_FILE = join(CERT_DIR, 'cert.pem');
const KEY_FILE  = join(CERT_DIR, 'key.pem');
const GEN_PY    = join(__dirname, 'gen_cert.py');

export function getCert() {
  if (!existsSync(CERT_DIR)) mkdirSync(CERT_DIR, { recursive: true });

  // Gera se não existir
  if (!existsSync(CERT_FILE) || !existsSync(KEY_FILE)) {
    try {
      execSync(`py "${GEN_PY}" "${CERT_FILE}" "${KEY_FILE}"`, { timeout: 15000 });
      console.log('🔐 Certificado SSL gerado para HTTPS local.');
    } catch (err) {
      console.warn('⚠️  Não gerou certificado SSL:', err.message);
      return null;
    }
  }

  if (existsSync(CERT_FILE) && existsSync(KEY_FILE)) {
    return { cert: readFileSync(CERT_FILE), key: readFileSync(KEY_FILE) };
  }
  return null;
}
