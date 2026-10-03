/**
 * storage — para onde vão os arquivos PESADOS do Samuel (modelos de IA, imagens, vídeos).
 *
 * O disco C: do usuário tem ~39 GB livres; o D: tem ~129 GB. Duas variáveis do .env redirecionam o volume:
 *   SAMUEL_MODELS_DIR=D:/Samuel/modelos   (pesos de modelos: vários GB)
 *   SAMUEL_MEDIA_DIR=D:/Samuel/midia      (imagens/vídeos gerados)
 * Sem elas, tudo continua no HOME como antes. A regra de segurança não muda: só se grava dentro do HOME ou dessas duas
 * pastas configuradas — nunca na raiz de um drive, nunca em pastas do sistema.
 */
import { homedir } from 'node:os';
import { join, resolve, sep, parse } from 'node:path';
import { existsSync } from 'node:fs';

const norm = (p) => resolve(p).toLowerCase();

/** Só usa as pastas do .env quando `home` é o HOME real (testes passam um HOME falso e ficam isolados). */
const real = (home) => home === homedir();

export function dirModelos({ env = process.env, home = homedir() } = {}) {
  const e = String(env.SAMUEL_MODELS_DIR || '').trim();
  return real(home) && e ? resolve(e) : join(home, 'Samuel', 'modelos');
}

export function dirMidia({ env = process.env, home = homedir() } = {}) {
  const e = String(env.SAMUEL_MEDIA_DIR || '').trim();
  return real(home) && e ? resolve(e) : join(home, 'Pictures', 'Samuel');
}

/** Pastas onde é permitido gravar arquivos gerados. */
export function raizesPermitidas({ env = process.env, home = homedir() } = {}) {
  const r = [resolve(home)];
  if (real(home)) for (const k of ['SAMUEL_MEDIA_DIR', 'SAMUEL_MODELS_DIR']) if (String(env[k] || '').trim()) r.push(resolve(env[k]));
  return r.filter((p) => parse(p).root !== p); // raiz de drive nunca vale como "pasta permitida"
}

export function dentroDePermitida(caminho, opts = {}) {
  const c = norm(caminho);
  return raizesPermitidas(opts).some((r) => c.startsWith(norm(r) + sep.toLowerCase()) || c === norm(r));
}

export function estadoArmazenamento({ env = process.env, home = homedir() } = {}) {
  const m = dirModelos({ env, home }), d = dirMidia({ env, home });
  return { modelos: { pasta: m, existe: existsSync(m) }, midia: { pasta: d, existe: existsSync(d) }, redirecionado: real(home) && !!(env.SAMUEL_MODELS_DIR || env.SAMUEL_MEDIA_DIR) };
}
