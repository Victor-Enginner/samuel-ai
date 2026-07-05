/**
 * Carrega variáveis do arquivo .env sem dependência externa
 */
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..', '..');

export function loadEnv() {
  const envPath = join(ROOT, '.env');
  
  if (!existsSync(envPath)) {
    console.warn('⚠️  Arquivo .env não encontrado. Copie .env.example para .env e configure suas chaves.');
    return;
  }

  const lines = readFileSync(envPath, 'utf-8').split('\n');
  
  for (const line of lines) {
    const trimmed = line.trim();
    // Ignora comentários e linhas vazias
    if (!trimmed || trimmed.startsWith('#')) continue;
    
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();

    // Remove aspas envolventes (single ou double)
    if ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    } else {
      // Remove comentários inline (ex: valor  # comentário) apenas se não estiver entre aspas
      const commentIdx = value.indexOf(' #');
      if (commentIdx !== -1) value = value.slice(0, commentIdx).trim();
    }

    // Não sobrescreve variáveis já definidas no ambiente
    if (!process.env[key]) {
      process.env[key] = value;
    }
  }
}
