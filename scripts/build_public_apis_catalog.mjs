/**
 * build_public_apis_catalog — converte o README do repositório public-apis (external/public-apis) num catálogo JSON pesquisável
 * (data/public_apis_catalogo.json), que a tool `apis_publicas_catalogo` consulta. Rode de novo para atualizar:
 *   git -C external/public-apis pull && node scripts/build_public_apis_catalog.mjs
 * Somente leitura do README; nenhuma chamada de rede.
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const README = join(ROOT, 'external', 'public-apis', 'README.md');
const OUT = join(ROOT, 'data', 'public_apis_catalogo.json');

export function parseReadme(md) {
  const apis = [];
  let categoria = null;
  for (const linha of md.split(/\r?\n/)) {
    const h = /^###\s+(.+?)\s*$/.exec(linha);
    if (h) { categoria = h[1]; continue; }
    if (!categoria || !linha.startsWith('|')) continue;
    const cel = linha.split('|').slice(1, -1).map((c) => c.trim());
    if (cel.length < 5) continue;
    const m = /^\[(.+?)\]\((https?:\/\/[^)\s]+)\)$/.exec(cel[0]);
    if (!m) continue; // cabeçalho / separador
    const auth = cel[2].replace(/`/g, '');
    apis.push({ nome: m[1], url: m[2], descricao: cel[1], auth: auth || 'No', https: /yes/i.test(cel[3]), cors: cel[4].toLowerCase(), categoria });
  }
  return apis;
}

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('build_public_apis_catalog.mjs')) {
  if (!existsSync(README)) { console.error('external/public-apis/README.md não encontrado (clone o repositório antes)'); process.exit(1); }
  const apis = parseReadme(readFileSync(README, 'utf8'));
  let commit = null;
  try { commit = execFileSync('git', ['-C', join(ROOT, 'external', 'public-apis'), 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim(); } catch { /* sem git */ }
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify({ fonte: 'https://github.com/public-apis/public-apis', commit, gerado_em: new Date().toISOString().slice(0, 10), total: apis.length, apis }));
  const cats = new Set(apis.map((a) => a.categoria));
  console.log(`${apis.length} APIs em ${cats.size} categorias → data/public_apis_catalogo.json (${commit || 'sem commit'})`);
  console.log('sem autenticação:', apis.filter((a) => /^no$/i.test(a.auth)).length);
}
