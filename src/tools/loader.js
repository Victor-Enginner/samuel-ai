/**
 * Tool Loader — Carrega todas as tools (nativas + user-tools)
 */

import { readdirSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));

/** Carrega todas as tools disponíveis */
export async function loadTools() {
  const tools = [];

  // Carrega tools nativas
  const nativeDir = join(__dirname, 'native');
  if (existsSync(nativeDir)) {
    const files = readdirSync(nativeDir).filter(f => f.endsWith('.js'));
    for (const file of files) {
      try {
        const mod = await import(pathToFileURL(join(nativeDir, file)).href);
        if (mod.default && mod.default.name) {
          tools.push(mod.default);
        }
      } catch (err) {
        console.warn(`⚠️  Erro ao carregar tool nativa ${file}:`, err.message);
      }
    }
  }

  // Carrega user-tools (skills criadas pelo usuário)
  const userDir = join(__dirname, 'user-tools');
  if (existsSync(userDir)) {
    const files = readdirSync(userDir).filter(f => f.endsWith('.js'));
    for (const file of files) {
      try {
        const mod = await import(pathToFileURL(join(userDir, file)).href);
        if (mod.default && mod.default.name) {
          tools.push(mod.default);
          console.log(`  ✨ Skill carregada: ${mod.default.name}`);
        }
      } catch (err) {
        console.warn(`⚠️  Erro ao carregar skill ${file}:`, err.message);
      }
    }
  }

  return tools;
}
