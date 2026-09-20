/**
 * Tool: public_apis_v2 — Pilar 6 expansao (100% gratis, sem chave, 0 tokens LLM).
 * Endpoints: feriados BR (BrasilAPI), CEP (BrasilAPI+ViaCEP), FIPE (BrasilAPI),
 * Wikipedia REST pt-BR, Dicionario (dicionario-aberto + fallback).
 * Cache TTL 5min. Mensagem pronta p/ TTS em `message`.
 */
import http from 'http';
import https from 'https';

function fetchJson(url, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    const client = url.startsWith('https') ? https : http;
    const req = client.get(url,
      { headers: { 'User-Agent': 'Samuel-AI/1.0', Accept: 'application/json' } },
      (res) => {
        if (res.statusCode < 200 || res.statusCode >= 300) {
          res.resume();
          return reject(new Error('HTTP ' + res.statusCode));
        }
        let body = '';
        res.on('data', (c) => { body += c; });
        res.on('end', () => {
          try { resolve(JSON.parse(body)); }
          catch (e) { reject(new Error('Resposta nao-JSON')); }
        });
      });
    req.on('error', reject);
    req.setTimeout(timeoutMs, () => { req.destroy(); reject(new Error('Timeout')); });
  });
}
let _fetchImpl = fetchJson;
export function __setFetchJson(fn) { _fetchImpl = fn || fetchJson; }
export function __resetFetchJson() { _fetchImpl = fetchJson; }
const CACHE_TTL_MS = 5 * 60 * 1000;
const _cache = new Map();
function cacheGet(k) {
  const h = _cache.get(k);
  if (!h) return null;
  if (Date.now() - h.ts > CACHE_TTL_MS) { _cache.delete(k); return null; }
  return h.value;
}
function cacheSet(k, v) {
  if (_cache.size > 200) _cache.delete(_cache.keys().next().value);
  _cache.set(k, { ts: Date.now(), value: v });
}
export function __clearCache() { _cache.clear(); }
function norm(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
}
function onlyDigits(s) { return String(s || '').replace(/\D/g, ''); }
function fmtDateBR(iso) {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return String(iso || '');
  return m[3] + '/' + m[2] + '/' + m[1];
}
function weekdayBR(iso) {
  try { return new Date(String(iso).slice(0, 10) + 'T12:00:00').toLocaleDateString('pt-BR', { weekday: 'long' }); }
  catch { return ''; }
}
export function validateV2Args(p = {}) {
  const errors = [];
  const VALID = ['feriados_nacionais', 'consulta_cep', 'tabela_fipe', 'wikipedia_resumo', 'dicionario_significado'];
  if (!p.action || !VALID.includes(p.action)) { errors.push('action invalida. Use: ' + VALID.join(', ') + '.'); return { ok: false, errors }; }
  if (p.action === 'feriados_nacionais' && p.ano !== undefined) {
    const y = Number(p.ano);
    if (!Number.isInteger(y) || y < 2000 || y > 2100) errors.push('ano deve ser entre 2000 e 2100.');
  }
  if (p.action === 'consulta_cep' && onlyDigits(p.cep).length !== 8) errors.push('cep deve ter 8 digitos.');
  if (p.action === 'tabela_fipe' && !p.codigoFipe && !p.marca) errors.push('Informe codigoFipe ou marca.');
  if (p.action === 'wikipedia_resumo' && String(p.termo || '').trim().length < 2) errors.push('termo obrigatorio.');
  if (p.action === 'dicionario_significado' && String(p.palavra || '').trim().length < 2) errors.push('palavra obrigatoria.');
  return { ok: errors.length === 0, errors };
}
async function actionFeriados(p = {}) {
  const year = p.ano ? Number(p.ano) : new Date().getFullYear();
  const ck = 'feriados:' + year;
  const hit = cacheGet(ck);
  if (hit) return Object.assign({}, hit, { cached: true });
  const data = await _fetchImpl('https://brasilapi.com.br/api/feriados/v1/' + year, 9000);
  if (!Array.isArray(data)) throw new Error('Resposta inesperada (feriados).');
  const feriados = data.map((f) => ({
    data: f.date, dataBR: fmtDateBR(f.date), diaSemana: weekdayBR(f.date),
    nome: f.name, tipo: f.type,
  }));
  const today = new Date().toISOString().slice(0, 10);
  const fut = [...feriados].sort((a, b) => (a.data < b.data ? -1 : 1));
  const prox = fut.find((f) => f.data >= today) || fut[0] || null;
  const lista = fut.map((f) => f.dataBR + ' (' + f.diaSemana + ') - ' + f.nome).join(' | ');
  const message = prox
    ? 'Feriados nacionais de ' + year + ': ' + lista + '. Proximo feriado: ' + prox.nome + ', dia ' + prox.dataBR + ', ' + prox.diaSemana + '.'
    : 'Calendario de ' + year + ' sem feriados retornados.';
  const out = { success: true, action: 'feriados_nacionais', ano: year, total: feriados.length, feriados, proximo: prox, message };
  cacheSet(ck, out);
  return out;
}
async function actionCep(p = {}) {
  const digits = onlyDigits(p.cep);
  const ck = 'cep:' + digits;
  const hit = cacheGet(ck);
  if (hit) return Object.assign({}, hit, { cached: true });
  let data = null; let fonte = 'BrasilAPI';
  try {
    data = await _fetchImpl('https://brasilapi.com.br/api/cep/v1/' + digits, 8000);
  } catch (e1) {
    try {
      fonte = 'ViaCEP';
      const v = await _fetchImpl('https://viacep.com.br/ws/' + digits + '/json/', 8000);
      if (v.erro) throw new Error('CEP nao encontrado');
      data = { street: v.logradouro, neighborhood: v.bairro, city: v.localidade, state: v.uf };
    } catch (e2) { return { success: false, action: 'consulta_cep', error: 'CEP ' + digits + ' nao encontrado.' }; }
  }
  const log = data.street || data.logradouro || '';
  const bai = data.neighborhood || data.bairro || '';
  const cid = data.city || data.localidade || '';
  const uf = data.state || data.uf || '';
  const out = {
    success: true, action: 'consulta_cep', fonte, cep: digits,
    logradouro: log, bairro: bai, cidade: cid, uf,
    message: 'CEP ' + digits.slice(0, 5) + '-' + digits.slice(5) + ': ' + log + (bai ? ', ' + bai : '') + ' - ' + cid + '/' + uf + '.',
  };
  cacheSet(ck, out);
  return out;
}
async function actionFipe(p = {}) {
  const rawTipo = norm(p.tipoVeiculo || 'carros').replace(/caminhoes|caminhões/g, 'caminhoes');
  const tipo = ['carros', 'motos', 'caminhoes'].includes(rawTipo) ? rawTipo : 'carros';
  if (p.codigoFipe) {
    const code = String(p.codigoFipe).trim();
    const ck = 'fipe:preco:' + code;
    const hit = cacheGet(ck);
    if (hit) return Object.assign({}, hit, { cached: true });
    try {
      const d = await _fetchImpl('https://brasilapi.com.br/api/fipe/preco/v1/' + encodeURIComponent(code), 9000);
      const veiculo = d.vehicle || d.veiculo || d.model || d.modelo || '';
      const preco = d.price || d.preco || d.valor || '';
      const out = {
        success: true, action: 'tabela_fipe', modo: 'preco_por_codigo',
        codigoFipe: code, veiculo, marca: d.brand || d.marca || '',
        ano: d.modelYear || d.anoModelo || '', preco,
        mesReferencia: d.monthOfReference || d.mesReferencia || '',
        message: 'Tabela FIPE ' + code + ': ' + veiculo + ' - valor ' + preco + '.',
      };
      cacheSet(ck, out);
      return out;
    } catch (e) { return { success: false, action: 'tabela_fipe', error: 'Codigo FIPE "' + code + '" nao encontrado.' }; }
  }
  const ck = 'fipe:marcas:' + tipo + ':' + norm(p.marca).slice(0, 40);
  const hit = cacheGet(ck);
  if (hit) return Object.assign({}, hit, { cached: true });
  const lista = await _fetchImpl('https://brasilapi.com.br/api/fipe/marcas/v1/' + tipo, 9000);
  if (!Array.isArray(lista)) throw new Error('Resposta inesperada (marcas).');
  const q = norm(p.marca);
  const matches = lista.filter((m) => norm(m.nome || m.name).includes(q)).slice(0, 10)
    .map((m) => ({ codigo: m.codigo !== undefined ? m.codigo : m.code, nome: m.nome !== undefined ? m.nome : m.name }));
  const nomes = matches.map((m) => m.nome + ' (codigo ' + m.codigo + ')').join(' | ');
  const out = {
    success: true, action: 'tabela_fipe', modo: 'busca_marca',
    tipoVeiculo: tipo, marca: p.marca, resultados: matches,
    message: matches.length
      ? 'Marcas de ' + tipo + ' com "' + p.marca + '": ' + nomes + '. Use o codigo FIPE para o preco exato.'
      : 'Nenhuma marca de ' + tipo + ' para "' + p.marca + '".',
  };
  cacheSet(ck, out);
  return out;
}

async function actionWikipedia(p = {}) {
  const t = String(p.termo || '').trim();
  const ck = 'wiki:' + norm(t).slice(0, 80);
  const hit = cacheGet(ck);
  if (hit) return Object.assign({}, hit, { cached: true });
  const d = await _fetchImpl('https://pt.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(t), 9000);
  if (d && d.type === 'disambiguation') {
    const out = { success: true, action: 'wikipedia_resumo', termo: t, titulo: d.title || t, ambiguo: true, message: '"' + t + '" tem varios significados. ' + String(d.extract || '').slice(0, 220) };
    cacheSet(ck, out); return out;
  }
  if (!d || !d.extract) return { success: false, action: 'wikipedia_resumo', error: 'Verberte nao encontrado para "' + t + '".' };
  const curto = d.extract.length > 420 ? d.extract.slice(0, 417).replace(/\s+\S*$/, '') + '...' : d.extract;
  const out = { success: true, action: 'wikipedia_resumo', termo: t, titulo: d.title || t, descricao: d.description || '', resumo: d.extract, resumoCurto: curto, url: (d.content_urls && d.content_urls.desktop && d.content_urls.desktop.page) || ('https://pt.wikipedia.org/wiki/' + encodeURIComponent(t)), message: 'Wikipedia sobre ' + (d.title || t) + ': ' + curto };
  cacheSet(ck, out); return out;
}
function parseDicio(entry) {
  const xml = Array.isArray(entry) ? entry[0] && entry[0].xml : (entry && (entry.xml || (entry[0] && entry[0].xml)));
  if (!xml) return null;
  const defs = [...String(xml).matchAll(/<def>([\s\S]*?)<\/def>/g)].map((m) => m[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()).filter((s) => s.length > 3).slice(0, 3);
  if (!defs.length) return null;
  const etym = ((String(xml).match(/<etym>([\s\S]*?)<\/etym>/) || [])[1] || '').replace(/<[^>]+>/g, ' ').trim();
  const cls = ((String(xml).match(/<gramGrp>([\s\S]*?)<\/gramGrp>/) || [])[1] || '').replace(/<[^>]+>/g, ' ').trim();
  return { definicoes: defs, etimologia: etym, classe: cls };
}
async function actionDicio(p = {}) {
  const w = String(p.palavra || '').trim().toLowerCase();
  const ck = 'dic:' + norm(w).slice(0, 40);
  const hit = cacheGet(ck);
  if (hit) return Object.assign({}, hit, { cached: true });
  try {
    const d = await _fetchImpl('https://api.dicionario-aberto.net/word/' + encodeURIComponent(w), 8000);
    const parsed = parseDicio(d);
    if (!parsed) throw new Error('sem definicao');
    const out = Object.assign({ success: true, action: 'dicionario_significado', fonte: 'dicionario-aberto', palavra: w }, parsed, { message: '"' + w + '"' + (parsed.classe ? ' (' + parsed.classe + ')' : '') + ' significa: ' + parsed.definicoes[0] });
    cacheSet(ck, out); return out;
  } catch (e1) {
    try {
      const d2 = await _fetchImpl('https://dicio-api-ten.vercel.app/v2/verbete/' + encodeURIComponent(w), 8000);
      const ms = d2[0] && d2[0].meanings ? d2[0].meanings : (d2.meanings || []);
      const flat = ms.flatMap((m) => (typeof m === 'string' ? [m] : (m.definitions || m.content || []))).filter(Boolean).slice(0, 3);
      if (!flat.length) throw new Error('vazio');
      const out = { success: true, action: 'dicionario_significado', fonte: 'dicio-api (fallback)', palavra: w, definicoes: flat.map(String), classe: '', etimologia: '', message: '"' + w + '" significa: ' + String(flat[0]).slice(0, 280) };
      cacheSet(ck, out); return out;
    } catch (e2) { return { success: false, action: 'dicionario_significado', error: 'Palavra "' + w + '" nao encontrada.' }; }
  }
}
export async function runPublicApisV2(params = {}) {
  const v = validateV2Args(params);
  if (!v.ok) return { success: false, action: params.action || 'desconhecida', error: v.errors.join(' ') };
  try {
    if (params.action === 'feriados_nacionais') return await actionFeriados(params);
    if (params.action === 'consulta_cep') return await actionCep(params);
    if (params.action === 'tabela_fipe') return await actionFipe(params);
    if (params.action === 'wikipedia_resumo') return await actionWikipedia(params);
    if (params.action === 'dicionario_significado') return await actionDicio(params);
    return { success: false, action: params.action, error: 'Acao desconhecida.' };
  } catch (e) { return { success: false, action: params.action, error: e.message }; }
}
export default {
  name: 'public_apis_v2',
  description: 'APIs publicas gratuitas sem chave: feriados BR, CEP, FIPE, Wikipedia e dicionario PT-BR. Zero LLM.',
  parameters: {
    type: 'object',
    properties: {
      action: { type: 'string', enum: ['feriados_nacionais', 'consulta_cep', 'tabela_fipe', 'wikipedia_resumo', 'dicionario_significado'] },
      ano: { type: 'integer' }, cep: { type: 'string' }, codigoFipe: { type: 'string' },
      tipoVeiculo: { type: 'string', enum: ['carros', 'motos', 'caminhoes'] },
      marca: { type: 'string' }, termo: { type: 'string' }, palavra: { type: 'string' },
    },
    required: ['action'],
  },
  async execute(args) { return await runPublicApisV2(args || {}); },
};
