/**
 * Tool: file_io
 * Operações completas em arquivos e pastas do usuário.
 * Ações: read, write, append, list, delete, copy, move, search, info
 *
 * Salto 1 (Auditoria 2026-09-16): jail de workspace — caminhos absolutos fora
 * das raízes permitidas (perfil do usuário, diretório do projeto e raízes extras
 * via SAMUEL_FS_EXTRA_ROOTS) são rejeitados antes de qualquer I/O.
 */

import {
  readFileSync, writeFileSync, appendFileSync, readdirSync,
  existsSync, unlinkSync, copyFileSync, renameSync, statSync, mkdirSync,
} from 'fs';
import { join, basename, extname, dirname as pathDirname, resolve, isAbsolute } from 'path';
import os from 'os';

const HOME = os.homedir();

// Aliases para pastas conhecidas
const FOLDER_ALIASES = {
  'desktop':          join(HOME, 'Desktop'),
  'área de trabalho': join(HOME, 'Desktop'),
  'area de trabalho': join(HOME, 'Desktop'),
  'downloads':        join(HOME, 'Downloads'),
  'documentos':       join(HOME, 'Documents'),
  'documents':        join(HOME, 'Documents'),
  'imagens':          join(HOME, 'Pictures'),
  'pictures':         join(HOME, 'Pictures'),
  'músicas':          join(HOME, 'Music'),
  'musicas':          join(HOME, 'Music'),
  'vídeos':           join(HOME, 'Videos'),
  'videos':           join(HOME, 'Videos'),
};

// ─── Salto 1 (Auditoria 2026-09-16): Jail de workspace ────────────────────────
// Antes: safePath() aceitava QUALQUER caminho absoluto (C:\Windows\... passava).
// Agora: caminhos absolutos fora das raízes permitidas são rejeitados.
// Env vars: SAMUEL_FS_EXTRA_ROOTS="D:\Projetos;E:\dados" (separador ';')
//           SAMUEL_FS_JAIL=false desliga o jail (não recomendado).
const EXTRA_ROOTS = String(process.env.SAMUEL_FS_EXTRA_ROOTS || '')
  .split(';')
  .map(s => s.trim())
  .filter(Boolean)
  .map(s => resolve(s).toLowerCase());

const JAIL_ROOTS = [
  resolve(HOME).toLowerCase(),
  resolve(process.cwd()).toLowerCase(),
  ...EXTRA_ROOTS,
];

/**
 * Valida que o path resolvido está dentro de uma raiz permitida.
 * Resolve paths simbólicos (`..`) ANTES de comparar — evita bypass por traversal.
 * Retorna { ok, resolved } ou { ok: false, reason }.
 */
export function checkPathJail(rawPath) {
  const resolved = resolve(rawPath);
  if (String(process.env.SAMUEL_FS_JAIL) === 'false') return { ok: true, resolved };
  const lower = resolved.toLowerCase();
  for (const root of JAIL_ROOTS) {
    if (lower === root || lower.startsWith(root + '\\') || lower.startsWith(root + '/')) {
      return { ok: true, resolved };
    }
  }
  return {
    ok: false,
    reason: `Caminho fora da área permitida: ${resolved}. Raízes permitidas: perfil do usuário, diretório do projeto${EXTRA_ROOTS.length ? ' e ' + EXTRA_ROOTS.join(', ') : ''}.`,
  };
}

function safePath(filePath) {
  if (!filePath) return join(HOME, 'Desktop');
  const lower = filePath.toLowerCase().trim();
  if (FOLDER_ALIASES[lower]) return FOLDER_ALIASES[lower];
  // Sem separador de diretório → coloca no Desktop
  if (!filePath.includes('/') && !filePath.includes('\\')) {
    return join(HOME, 'Desktop', filePath);
  }
  return filePath;
}

/**
 * safePath + jail: alias/resolução e então validação de fronteira.
 * Retorna o path resolvido ou um objeto { jailError }.
 */
function guardedPath(filePath) {
  const p = safePath(filePath);
  const check = checkPathJail(isAbsolute(p) ? p : resolve(p));
  if (!check.ok) return { jailError: check.reason };
  return { path: check.resolved };
}

/**
 * Resolve como o file_io faria (alias + Desktop p/ nome simples) e valida o jail.
 * Retorna { ok, path } ou { ok:false, error }.
 */
export function jailResolve(filePath) {
  if (!filePath) return { ok: true, path: join(HOME, 'Desktop') };
  const g = guardedPath(filePath);
  if (g.jailError) return { ok: false, path: String(filePath), error: g.jailError };
  return { ok: true, path: g.path };
}

function formatSize(bytes) {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)}MB`;
}

export default {
  name: 'file_io',
  description: 'Operações em arquivos e pastas: ler, criar, editar, listar, deletar, copiar, mover, buscar conteúdo, ver informações. Exemplos: "leia o arquivo notas.txt", "liste a pasta Downloads", "procure a palavra reunião no arquivo ata.txt"',
  parameters: {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        enum: ['read', 'write', 'append', 'list', 'delete', 'copy', 'move', 'search', 'info'],
        description: 'read=ler, write=criar/sobrescrever, append=adicionar ao final, list=listar pasta, delete=apagar, copy=copiar, move=mover/renomear, search=buscar texto no arquivo, info=tamanho/data',
      },
      path: { type: 'string', description: 'Caminho do arquivo ou pasta' },
      dest: { type: 'string', description: 'Destino (para copy e move)' },
      content: { type: 'string', description: 'Conteúdo para write/append' },
      query: { type: 'string', description: 'Texto para buscar (action=search)' },
    },
    required: ['action'],
  },

  async execute({ action, path: filePath, dest, content, query }) {
    // Valida TODOS os paths de uma vez, antes de qualquer I/O (Salto 1)
    const requested = [filePath, dest].filter(Boolean);
    const guards = requested.map(guardedPath);
    const jailFail = guards.find(g => g.jailError);
    if (jailFail) return { error: jailFail.jailError, jailBlocked: true };

    switch (action) {

      case 'read': {
        const p = safePath(filePath);
        if (!existsSync(p)) return { error: `Arquivo não encontrado: ${p}` };
        try {
          const text = readFileSync(p, 'utf-8');
          const truncated = text.length > 8000;
          return { success: true, path: p, content: text.slice(0, 8000), truncated, chars: text.length };
        } catch (err) { return { error: `Erro ao ler: ${err.message}` }; }
      }

      case 'write': {
        if (!filePath) return { error: 'Forneça o caminho do arquivo.' };
        if (content === undefined || content === null) return { error: 'Forneça o conteúdo.' };
        const p = safePath(filePath);
        try {
          mkdirSync(pathDirname(p), { recursive: true });
          writeFileSync(p, content, 'utf-8');
          return { success: true, path: p, message: `Arquivo salvo: ${p}` };
        } catch (err) { return { error: `Erro ao salvar: ${err.message}` }; }
      }

      case 'append': {
        if (!filePath) return { error: 'Forneça o caminho do arquivo.' };
        if (!content) return { error: 'Forneça o conteúdo a adicionar.' };
        const p = safePath(filePath);
        try {
          appendFileSync(p, '\n' + content, 'utf-8');
          return { success: true, path: p, message: `Conteúdo adicionado ao final de: ${basename(p)}` };
        } catch (err) { return { error: `Erro ao adicionar: ${err.message}` }; }
      }

      case 'list': {
        const p = safePath(filePath || join(HOME, 'Desktop'));
        if (!existsSync(p)) return { error: `Pasta não encontrada: ${p}` };
        try {
          const entries = readdirSync(p, { withFileTypes: true }).slice(0, 100);
          const files = entries.map(e => ({
            nome: e.name,
            tipo: e.isDirectory() ? 'pasta' : 'arquivo',
            ext:  e.isFile() ? extname(e.name) : '',
          }));
          return { success: true, path: p, arquivos: files, total: files.length };
        } catch (err) { return { error: `Erro ao listar: ${err.message}` }; }
      }

      case 'delete': {
        if (!filePath) return { error: 'Forneça o caminho do arquivo.' };
        const p = safePath(filePath);
        if (!existsSync(p)) return { error: `Arquivo não encontrado: ${p}` };
        try {
          unlinkSync(p);
          return { success: true, message: `Arquivo deletado: ${basename(p)}` };
        } catch (err) { return { error: `Erro ao deletar: ${err.message}` }; }
      }

      case 'copy': {
        if (!filePath || !dest) return { error: 'Forneça path (origem) e dest (destino).' };
        const src  = safePath(filePath);
        const dst  = safePath(dest);
        if (!existsSync(src)) return { error: `Arquivo origem não encontrado: ${src}` };
        try {
          mkdirSync(pathDirname(dst), { recursive: true });
          copyFileSync(src, dst);
          return { success: true, message: `Copiado: ${basename(src)} → ${dst}` };
        } catch (err) { return { error: `Erro ao copiar: ${err.message}` }; }
      }

      case 'move': {
        if (!filePath || !dest) return { error: 'Forneça path (origem) e dest (destino).' };
        const src = safePath(filePath);
        const dst = safePath(dest);
        if (!existsSync(src)) return { error: `Arquivo não encontrado: ${src}` };
        try {
          mkdirSync(pathDirname(dst), { recursive: true });
          renameSync(src, dst);
          return { success: true, message: `Movido: ${basename(src)} → ${dst}` };
        } catch (err) { return { error: `Erro ao mover: ${err.message}` }; }
      }

      case 'search': {
        if (!filePath) return { error: 'Forneça o caminho do arquivo.' };
        if (!query)    return { error: 'Forneça o texto para buscar (query).' };
        const p = safePath(filePath);
        if (!existsSync(p)) return { error: `Arquivo não encontrado: ${p}` };
        try {
          const lines  = readFileSync(p, 'utf-8').split('\n');
          const lower  = query.toLowerCase();
          const hits   = lines
            .map((l, i) => ({ linha: i + 1, texto: l.trim() }))
            .filter(l => l.texto.toLowerCase().includes(lower));
          return {
            success: true,
            path: p,
            query,
            ocorrencias: hits.slice(0, 30),
            total: hits.length,
            message: hits.length > 0
              ? `"${query}" encontrado ${hits.length}x em ${basename(p)}`
              : `"${query}" não encontrado em ${basename(p)}`,
          };
        } catch (err) { return { error: `Erro ao buscar: ${err.message}` }; }
      }

      case 'info': {
        const p = safePath(filePath);
        if (!existsSync(p)) return { error: `Não encontrado: ${p}` };
        try {
          const st = statSync(p);
          return {
            success: true,
            path: p,
            nome: basename(p),
            tamanho: formatSize(st.size),
            bytes: st.size,
            tipo: st.isDirectory() ? 'pasta' : 'arquivo',
            modificado: new Date(st.mtimeMs).toLocaleString('pt-BR'),
            criado: new Date(st.birthtimeMs).toLocaleString('pt-BR'),
          };
        } catch (err) { return { error: `Erro ao obter info: ${err.message}` }; }
      }

      default:
        return { error: `Ação desconhecida: "${action}". Use: read, write, append, list, delete, copy, move, search, info` };
    }
  },
};
