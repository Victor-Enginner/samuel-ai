/**
 * fileOrganizer — organiza uma pasta em subpastas por tipo (ou por mês) de forma SEGURA:
 *   planejar (só lista, não mexe em nada) → aplicar (com aprovação) → desfazer (manifesto de undo).
 *
 * Garantias (cada uma tem teste):
 *  • nunca apaga e nunca sobrescreve (destino existente → "nome (2).ext");
 *  • só pastas DENTRO do HOME e nunca a raiz do HOME, AppData, Windows, Program Files, raiz de drive;
 *  • recusa pastas de PROJETO (.git, package.json, pyproject.toml, *.sln…) — não bagunça repositórios;
 *  • só nível 1 (não desce em subpastas); ignora ocultos/sistema, atalhos (.lnk/.url), links simbólicos,
 *    arquivos modificados há menos de `minAgeMs` (podem estar em uso) e extensões desconhecidas;
 *  • aplicar revalida cada arquivo (mesmo tamanho/mtime do plano) — se mudou, pula;
 *  • tudo que foi movido fica num manifesto → desfazer devolve cada arquivo ao lugar de origem.
 */
import { existsSync, lstatSync, mkdirSync, readdirSync, realpathSync, renameSync, rmdirSync, writeFileSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, extname, join, parse, resolve, sep } from 'node:path';
import { homedir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const DATA_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'data', 'organizer');

export const CATEGORIAS = {
  Imagens: ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp', '.svg', '.heic', '.tiff', '.ico', '.avif', '.psd'],
  Videos: ['.mp4', '.mkv', '.mov', '.avi', '.wmv', '.webm', '.flv', '.m4v'],
  Audio: ['.mp3', '.wav', '.flac', '.aac', '.ogg', '.m4a', '.opus', '.wma'],
  Documentos: ['.pdf', '.doc', '.docx', '.txt', '.rtf', '.odt', '.md', '.epub'],
  Planilhas: ['.xls', '.xlsx', '.csv', '.ods'],
  Apresentacoes: ['.ppt', '.pptx', '.odp', '.key'],
  Compactados: ['.zip', '.rar', '.7z', '.tar', '.gz', '.bz2'],
  Instaladores: ['.exe', '.msi', '.msix', '.dmg', '.iso', '.apk'],
  Codigo: ['.js', '.ts', '.py', '.json', '.html', '.css', '.java', '.c', '.cpp', '.cs', '.go', '.rs', '.sh', '.ipynb'],
  Modelos3D: ['.glb', '.gltf', '.obj', '.fbx', '.stl', '.blend'],
};
const EXT_TO_CAT = new Map(Object.entries(CATEGORIAS).flatMap(([c, exts]) => exts.map((e) => [e, c])));
const CATEGORY_DIRS = new Set(Object.keys(CATEGORIAS));

const PROJECT_MARKERS = ['.git', 'package.json', 'pyproject.toml', 'Cargo.toml', 'go.mod', 'pom.xml', 'node_modules', '.vscode', '.idea'];
const SKIP_EXT = new Set(['.lnk', '.url', '.ini', '.tmp', '.part', '.crdownload', '.download', '.lock']);
const FORBIDDEN_SEGMENTS = ['appdata', 'windows', 'program files', 'program files (x86)', 'programdata', '$recycle.bin', 'system volume information', 'node_modules', '.ssh', '.git'];
const KNOWN = { downloads: 'Downloads', download: 'Downloads', desktop: 'Desktop', 'area de trabalho': 'Desktop', documentos: 'Documents', documents: 'Documents', imagens: 'Pictures', pictures: 'Pictures', fotos: 'Pictures', videos: 'Videos', musicas: 'Music', musica: 'Music', music: 'Music' };

const low = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export const categoriaDe = (nome) => EXT_TO_CAT.get(extname(nome).toLowerCase()) || null;

/** "downloads" → <home>\Downloads; caminho absoluto → ele mesmo. */
export function resolverPasta(entrada, home = homedir()) {
  const e = String(entrada || '').trim().replace(/^["']|["']$/g, '');
  if (!e) throw new Error('informe a pasta (ex.: "downloads", "desktop" ou um caminho dentro do seu usuário)');
  const apelido = KNOWN[low(e)];
  if (!apelido) return resolve(e);
  return (home === homedir() && pastaConhecidaDoWindows(apelido)) || join(home, apelido);
}

/** Pastas redirecionadas (ex.: Downloads em outro drive) vivem no registro; sem isso "downloads" apontaria para o lugar errado. */
const REG_NOME = { Downloads: '{374DE290-123F-4565-9164-39C4925E467B}', Desktop: 'Desktop', Documents: 'Personal', Pictures: 'My Pictures', Videos: 'My Video', Music: 'My Music' };
function pastaConhecidaDoWindows(apelido) {
  if (process.platform !== 'win32' || !REG_NOME[apelido]) return null;
  try {
    const out = execFileSync('reg', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders', '/v', REG_NOME[apelido]], { encoding: 'utf8', windowsHide: true, timeout: 5000 });
    const m = /REG_(?:EXPAND_)?SZ\s+(.+?)\s*$/m.exec(out);
    return m ? m[1].replace(/%([^%]+)%/g, (_, v) => process.env[v] ?? `%${v}%`) : null;
  } catch { return null; }
}

/** Lança se a pasta não for segura para organizar. Devolve o caminho real. */
export function validarPasta(dir, { home = homedir() } = {}) {
  if (!existsSync(dir)) throw new Error(`a pasta não existe: ${dir}`);
  const real = realpathSync(dir);
  if (!statSync(real).isDirectory()) throw new Error(`não é uma pasta: ${dir}`);
  const homeR = realpathSync(home);
  const norm = (p) => p.toLowerCase();
  if (parse(real).root === real) throw new Error(`recuso organizar a raiz de um drive (${real}). Se a sua pasta Downloads aponta para a raiz de um drive, indique uma SUBPASTA (ex.: ${real}Downloads) ou mova os arquivos para uma pasta`);
  // raízes permitidas: o HOME + ORGANIZER_ALLOWED_ROOTS (pastas absolutas separadas por ";", nunca a raiz de um drive)
  const permitidas = [homeR, ...String(process.env.ORGANIZER_ALLOWED_ROOTS || '').split(';').map((s) => s.trim()).filter((s) => s && parse(resolve(s)).root !== resolve(s) && existsSync(s)).map((s) => realpathSync(s))];
  const base = permitidas.find((r) => norm(real) === norm(r) || norm(real).startsWith(norm(r + sep)));
  if (base && norm(real) === norm(base) && norm(base) === norm(homeR)) throw new Error('recuso organizar a raiz do seu usuário; escolha uma subpasta (Downloads, Desktop…)');
  if (!base) throw new Error(`só organizo pastas dentro de ${homeR}${permitidas.length > 1 ? ' ou ' + permitidas.slice(1).join(', ') : ''} (defina ORGANIZER_ALLOWED_ROOTS para liberar outra pasta sua)`);
  const rel = real.slice(base.length + 1).split(sep).map((s) => s.toLowerCase());
  const proibido = rel.find((s) => FORBIDDEN_SEGMENTS.includes(s));
  if (proibido) throw new Error(`pasta protegida (${proibido}): não vou mexer aqui`);
  const nomes = readdirSync(real);
  const marca = PROJECT_MARKERS.find((m) => nomes.includes(m)) || (nomes.some((n) => n.toLowerCase().endsWith('.sln')) ? '.sln' : null);
  if (marca) throw new Error(`parece uma pasta de PROJETO (encontrei ${marca}); não organizo repositórios/projetos`);
  return real;
}

function destinoLivre(pasta, nome, reservados) {
  const { name, ext } = parse(nome);
  let cand = join(pasta, nome);
  for (let i = 2; existsSync(cand) || reservados.has(cand.toLowerCase()); i++) cand = join(pasta, `${name} (${i})${ext}`);
  reservados.add(cand.toLowerCase());
  return cand;
}

const MESES = ['01-jan', '02-fev', '03-mar', '04-abr', '05-mai', '06-jun', '07-jul', '08-ago', '09-set', '10-out', '11-nov', '12-dez'];

/**
 * Monta o plano SEM tocar em nada. modo: 'por_tipo' | 'por_mes'.
 * @returns {{id:string, pasta:string, modo:string, moves:Array, ignorados:Array, resumo:object}}
 */
export function planejar(entrada, { modo = 'por_tipo', home = homedir(), minAgeMs = 10 * 60_000, maxMoves = 500, agora = Date.now(), dataDir = DATA_DIR } = {}) {
  if (!['por_tipo', 'por_mes'].includes(modo)) throw new Error('modo deve ser por_tipo ou por_mes');
  const pasta = validarPasta(resolverPasta(entrada, home), { home });
  const moves = [];
  const ignorados = [];
  const reservados = new Set();

  for (const nome of readdirSync(pasta)) {
    const p = join(pasta, nome);
    let st;
    try { st = lstatSync(p); } catch { continue; }
    if (st.isDirectory()) { if (!CATEGORY_DIRS.has(nome)) ignorados.push({ nome, motivo: 'subpasta (não desço em pastas)' }); continue; }
    if (st.isSymbolicLink()) { ignorados.push({ nome, motivo: 'link simbólico' }); continue; }
    if (nome.startsWith('.') || nome.startsWith('~$') || nome.toLowerCase() === 'desktop.ini') { ignorados.push({ nome, motivo: 'oculto/sistema' }); continue; }
    const ext = extname(nome).toLowerCase();
    if (SKIP_EXT.has(ext)) { ignorados.push({ nome, motivo: `extensão ${ext} não é movida (atalho/temporário)` }); continue; }
    if (agora - st.mtimeMs < minAgeMs) { ignorados.push({ nome, motivo: 'modificado há poucos minutos (pode estar em uso)' }); continue; }
    const cat = categoriaDe(nome);
    if (!cat) { ignorados.push({ nome, motivo: 'tipo desconhecido (deixo onde está)' }); continue; }
    if (moves.length >= maxMoves) { ignorados.push({ nome, motivo: `limite de ${maxMoves} movimentos por plano` }); continue; }
    const sub = modo === 'por_tipo' ? cat : join(cat, `${new Date(st.mtimeMs).getFullYear()}`, MESES[new Date(st.mtimeMs).getMonth()]);
    const para = destinoLivre(join(pasta, sub), nome, reservados);
    moves.push({ de: p, para, categoria: cat, tamanho: st.size, mtimeMs: st.mtimeMs });
  }

  const resumo = {};
  for (const m of moves) resumo[m.categoria] = (resumo[m.categoria] || 0) + 1;
  const plano = { id: `org_${Date.now().toString(36)}_${randomUUID().slice(0, 6)}`, pasta, modo, criado_em: new Date(agora).toISOString(), status: 'planejado', moves, ignorados, resumo };
  salvar(plano, dataDir);
  return plano;
}

function salvar(plano, dataDir) {
  mkdirSync(dataDir, { recursive: true });
  writeFileSync(join(dataDir, `${plano.id}.json`), JSON.stringify(plano, null, 2), 'utf8');
}
export function carregar(id, dataDir = DATA_DIR) {
  if (!/^org_[a-z0-9_]+$/i.test(String(id))) throw new Error('id de plano inválido');
  const f = join(dataDir, `${id}.json`);
  if (!existsSync(f)) throw new Error(`plano não encontrado: ${id}`);
  return JSON.parse(readFileSync(f, 'utf8'));
}

/** Executa o plano. Cada arquivo é revalidado; nada é apagado ou sobrescrito. */
export function aplicar(id, { home = homedir(), dataDir = DATA_DIR } = {}) {
  const plano = carregar(id, dataDir);
  if (plano.status !== 'planejado') throw new Error(`plano ${id} está "${plano.status}"; só planos "planejado" podem ser aplicados`);
  validarPasta(plano.pasta, { home }); // a pasta ainda é segura?
  const feitos = [];
  const pulados = [];
  const reservados = new Set();
  const pastasCriadas = [];

  for (const m of plano.moves) {
    try {
      if (!existsSync(m.de)) { pulados.push({ arquivo: m.de, motivo: 'não existe mais' }); continue; }
      const st = lstatSync(m.de);
      if (st.isSymbolicLink() || st.size !== m.tamanho || Math.abs(st.mtimeMs - m.mtimeMs) > 1) { pulados.push({ arquivo: m.de, motivo: 'mudou desde o plano' }); continue; }
      const dir = dirname(m.para);
      if (!existsSync(dir)) { mkdirSync(dir, { recursive: true }); pastasCriadas.push(dir); }
      const para = existsSync(m.para) ? destinoLivre(dir, basename(m.para), reservados) : m.para; // nunca sobrescreve
      renameSync(m.de, para);
      feitos.push({ de: m.de, para });
    } catch (e) {
      pulados.push({ arquivo: m.de, motivo: e.message });
    }
  }
  Object.assign(plano, { status: 'aplicado', aplicado_em: new Date().toISOString(), feitos, pulados, pastas_criadas: pastasCriadas });
  salvar(plano, dataDir);
  return { id, pasta: plano.pasta, movidos: feitos.length, pulados, pastas_criadas: pastasCriadas.length };
}

/** Devolve cada arquivo movido ao lugar original. Não sobrescreve nada; remove só pastas vazias que o plano criou. */
export function desfazer(id, { dataDir = DATA_DIR } = {}) {
  const plano = carregar(id, dataDir);
  if (plano.status !== 'aplicado') throw new Error(`plano ${id} está "${plano.status}"; só planos "aplicado" podem ser desfeitos`);
  let devolvidos = 0;
  const problemas = [];
  for (const f of [...plano.feitos].reverse()) {
    try {
      if (!existsSync(f.para)) { problemas.push({ arquivo: f.para, motivo: 'não está mais lá (movido ou apagado por você)' }); continue; }
      if (existsSync(f.de)) { problemas.push({ arquivo: f.de, motivo: 'já existe um arquivo no lugar original; não sobrescrevo' }); continue; }
      renameSync(f.para, f.de);
      devolvidos++;
    } catch (e) {
      problemas.push({ arquivo: f.para, motivo: e.message });
    }
  }
  for (const d of [...(plano.pastas_criadas || [])].sort((a, b) => b.length - a.length)) {
    try { if (existsSync(d) && readdirSync(d).length === 0) rmdirSync(d); } catch { /* não vazia: deixa */ }
  }
  // pastas-pai criadas em modo por_mes (ano/categoria) também, se vazias
  for (const d of new Set((plano.pastas_criadas || []).flatMap((p) => [dirname(p), dirname(dirname(p))]))) {
    try { if (d.startsWith(plano.pasta + sep) && existsSync(d) && readdirSync(d).length === 0 && CATEGORY_DIRS.has(basename(d))) rmdirSync(d); } catch { /* ok */ }
  }
  plano.status = 'desfeito';
  plano.desfeito_em = new Date().toISOString();
  salvar(plano, dataDir);
  return { id, devolvidos, problemas };
}
