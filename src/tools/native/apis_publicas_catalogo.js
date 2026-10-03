/**
 * Tool: apis_publicas_catalogo
 * Catálogo pesquisável de ~1.400 APIs PÚBLICAS/gratuitas (do repositório public-apis), com filtro por "sem chave".
 * Complementa public_apis / public_apis_v2 (que têm APIs específicas já integradas). Listas envelhecem: a ação `testar`
 * confere na hora se a API ainda responde — nunca prometa uma API sem testar.
 */
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const FILE = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'data', 'public_apis_catalogo.json');
let _cat = null;
const catalogo = () => (_cat ||= JSON.parse(readFileSync(FILE, 'utf8')));
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function buscarApis({ termo = '', categoria = '', sem_chave = false, limite = 15 } = {}, base = catalogo()) {
  const t = norm(termo).split(/\s+/).filter(Boolean);
  const c = norm(categoria);
  return base.apis
    .filter((a) => (!c || norm(a.categoria).includes(c)) && (!sem_chave || /^no$/i.test(a.auth)))
    .map((a) => ({ a, pts: t.reduce((s, w) => s + (norm(a.nome).includes(w) ? 3 : 0) + (norm(a.descricao).includes(w) ? 1 : 0) + (norm(a.categoria).includes(w) ? 1 : 0), 0) }))
    .filter((x) => t.length === 0 || x.pts > 0)
    .sort((x, y) => y.pts - x.pts)
    .slice(0, Math.min(40, Math.max(1, Number(limite) || 15)))
    .map(({ a }) => a);
}

export default {
  name: 'apis_publicas_catalogo',
  description:
    'Procura entre ~1.400 APIs públicas e gratuitas (lista public-apis): por assunto, categoria e se NÃO exige chave. ' +
    'action=buscar (termo/categoria/sem_chave), categorias (lista as categorias), testar (nome exato: confere se a API responde agora). ' +
    'Só recomende uma API depois de testar; a lista pode ter APIs mortas. Para clima, cotação, CEP, feriados etc. já existem as tools public_apis e public_apis_v2.',
  parameters: {
    type: 'object',
    properties: {
      action: { type: 'string', enum: ['buscar', 'categorias', 'testar'], description: 'O que fazer' },
      termo: { type: 'string', description: 'Assunto (ex.: "cachorro", "receitas", "space")' },
      categoria: { type: 'string', description: 'Filtro por categoria (ex.: "Animals", "Weather")' },
      sem_chave: { type: 'boolean', description: 'true = só APIs que não exigem autenticação' },
      nome: { type: 'string', description: 'Para testar: nome exato da API no catálogo' },
      limite: { type: 'number', description: 'Máximo de resultados (1–40; padrão 15)' },
    },
    required: ['action'],
  },
  timeoutMs: () => 30_000,

  async execute({ action = 'buscar', termo, categoria, sem_chave, nome, limite } = {}) {
    try {
      if (!existsSync(FILE)) return { sucesso: false, error: 'catálogo ausente: rode `node scripts/build_public_apis_catalog.mjs`' };
      const base = catalogo();
      if (action === 'categorias') {
        const n = {};
        for (const a of base.apis) n[a.categoria] = (n[a.categoria] || 0) + 1;
        return { sucesso: true, total_apis: base.total, categorias: Object.entries(n).sort((x, y) => y[1] - x[1]).map(([c, q]) => `${c} (${q})`), fonte: base.fonte, gerado_em: base.gerado_em };
      }
      if (action === 'buscar') {
        const r = buscarApis({ termo, categoria, sem_chave, limite }, base);
        return { sucesso: true, total_no_catalogo: base.total, encontrados: r.length, resultados: r, aviso: 'lista pública, pode conter APIs fora do ar: use action=testar antes de indicar', gerado_em: base.gerado_em };
      }
      if (action === 'testar') {
        const api = base.apis.find((a) => norm(a.nome) === norm(nome));
        if (!api) return { sucesso: false, error: `"${nome}" não está no catálogo (use action=buscar)` };
        const t0 = Date.now();
        try {
          const res = await fetch(api.url, { redirect: 'follow', signal: AbortSignal.timeout(12_000), headers: { 'user-agent': 'SamuelAI/1.0 (verificacao de disponibilidade)' } });
          return { sucesso: true, api: api.nome, url: api.url, no_ar: res.status < 500, http: res.status, ms: Date.now() - t0, auth: api.auth };
        } catch (e) {
          return { sucesso: true, api: api.nome, url: api.url, no_ar: false, erro: String(e.message).slice(0, 100), auth: api.auth };
        }
      }
      return { sucesso: false, error: `action desconhecida: ${action}` };
    } catch (e) {
      return { sucesso: false, error: e.message };
    }
  },
};
