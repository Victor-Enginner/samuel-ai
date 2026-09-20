/**
 * Media Store — armazenamento local das mídias geradas pelo Samuel.
 *
 * Toda imagem/vídeo gerado (Agnes, FreeLLMAPI, Pollinations…) é baixado para
 * `data/media/` e servido pelo próprio servidor via `/media/:arquivo`.
 * Motivo: o CSP da interface bloqueia hotlink externo aleatório, arquivos
 * externos expiram, e mídia local funciona offline e no histórico do chat.
 *
 * Segurança:
 *   - Nome do arquivo é sempre hash+extensão (nunca input do usuário)
 *   - MIME validado contra allowlist (imagem/vídeo apenas)
 *   - Downloads limitados em tamanho e tempo
 */

import { createHash } from 'crypto';
import { mkdir, writeFile, stat } from 'fs/promises';
import { existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const MEDIA_DIR = join(__dirname, '..', '..', 'data', 'media');

const MAX_DOWNLOAD_BYTES = 200 * 1024 * 1024; // 200MB (vídeos longos)
const DOWNLOAD_TIMEOUT_MS = 120_000;

/** Extensão aceita por MIME — allowlist explícita. */
const MIME_EXT = new Map([
  ['image/png', '.png'],
  ['image/jpeg', '.jpg'],
  ['image/webp', '.webp'],
  ['image/gif', '.gif'],
  ['video/mp4', '.mp4'],
  ['video/webm', '.webm'],
]);

/** MIME aceito por extensão de URL (fallback quando o server não responde Content-Type). */
const EXT_MIME = new Map([
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.webp', 'image/webp'],
  ['.gif', 'image/gif'],
  ['.mp4', 'video/mp4'],
  ['.webm', 'video/webm'],
]);

export function mediaMimeForFile(name) {
  const dot = String(name || '').lastIndexOf('.');
  const ext = dot >= 0 ? String(name).slice(dot).toLowerCase() : '';
  return EXT_MIME.get(ext) || null;
}

/**
 * Baixa uma URL de mídia para o store local. Idempotente: se o hash do URL já
 * foi baixado, devolve o arquivo existente (sem re-baixar).
 *
 * @param {string} url - URL pública da mídia
 * @param {{ signal?: AbortSignal }} [opts]
 * @returns {Promise<{ file: string, url: string, mime: string, size: number, cached: boolean } | null>}
 *          null quando a URL não é baixável (data: URI já local, etc).
 */
export async function cacheMediaFromUrl(url, { signal } = {}) {
  const raw = String(url || '').trim();
  if (!raw) return null;

  // data: URI já é autocontida — a interface renderiza direto, nada a fazer.
  if (/^data:/i.test(raw)) return null;
  // URL local do próprio store: já está em cache.
  if (/^\/?media\//i.test(raw)) return null;

  let parsed;
  try { parsed = new URL(raw); } catch { return null; }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;

  const extFromUrl = (() => {
    const m = parsed.pathname.match(/(\.(png|jpe?g|webp|gif|mp4|webm))$/i);
    return m ? `.${m[1].toLowerCase().replace('jpeg', 'jpg')}` : '';
  })();

  const hash = createHash('sha256').update(raw).digest('hex').slice(0, 24);
  const existing = findCachedByHash(hash);
  if (existing) return existing;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('timeout')), DOWNLOAD_TIMEOUT_MS);
  const abortSignal = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;

  try {
    const response = await fetch(parsed.toString(), { signal: abortSignal });
    if (!response.ok) return null;

    const declared = String(response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const mime = MIME_EXT.has(declared) ? declared : (extFromUrl ? EXT_MIME.get(extFromUrl) : null);
    if (!mime) return null; // conteúdo não é mídia conhecida → não guarda

    const declaredLength = Number(response.headers.get('content-length') || 0);
    if (declaredLength > MAX_DOWNLOAD_BYTES) return null;

    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length === 0 || buffer.length > MAX_DOWNLOAD_BYTES) return null;

    const ext = MIME_EXT.get(mime);
    await mkdir(MEDIA_DIR, { recursive: true });
    const file = `${hash}${ext}`;
    const target = join(MEDIA_DIR, file);
    await writeFile(target, buffer);

    return { file, url: `/media/${file}`, mime, size: buffer.length, cached: false };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Localiza um arquivo em cache pelo hash (qualquer extensão conhecida).
 */
function findCachedByHash(hash) {
  for (const [, ext] of MIME_EXT) {
    const file = `${hash}${ext}`;
    const full = join(MEDIA_DIR, file);
    if (existsSync(full)) {
      return { file, url: `/media/${file}`, mime: EXT_MIME.get(ext), size: 0, cached: true };
    }
  }
  return null;
}

/**
 * Salva um Buffer/Data URI direto no store (ex.: mídia recebida em base64).
 */
export async function saveMediaBuffer(buffer, mime) {
  const normalized = String(mime || '').toLowerCase().split(';')[0].trim();
  const ext = MIME_EXT.get(normalized);
  if (!ext) throw new Error(`MIME de mídia não suportado: ${normalized || '(vazio)'}`);
  const data = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  if (!data.length) throw new Error('Buffer de mídia vazio.');

  const hash = createHash('sha256').update(data).digest('hex').slice(0, 24);
  await mkdir(MEDIA_DIR, { recursive: true });
  const file = `${hash}${ext}`;
  await writeFile(join(MEDIA_DIR, file), data);
  return { file, url: `/media/${file}`, mime: normalized, size: data.length, cached: false };
}

/**
 * Converte um Data URI de imagem/vídeo em arquivo do store.
 */
export async function saveMediaDataUri(dataUri) {
  const match = String(dataUri || '').match(/^data:([^;,]+);base64,(.+)$/s);
  if (!match) return null;
  try {
    return await saveMediaBuffer(Buffer.from(match[2], 'base64'), match[1]);
  } catch {
    return null;
  }
}

/** Estatísticas simples do store (para diagnóstico). */
export async function mediaStoreStats() {
  if (!existsSync(MEDIA_DIR)) return { files: 0, bytes: 0 };
  const { readdir } = await import('fs/promises');
  const files = await readdir(MEDIA_DIR);
  let bytes = 0;
  for (const f of files) {
    try { bytes += (await stat(join(MEDIA_DIR, f))).size; } catch { /* arquivo sumiu */ }
  }
  return { files: files.length, bytes };
}
