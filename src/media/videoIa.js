/**
 * videoIa — orquestra geração de vídeo por IA em provedores de nuvem (fal.ai, OpenRouter) com TRAVA DE CUSTO,
 * download seguro e verificação do arquivo (ffprobe). Provedor gratuito de verdade NÃO existe para vídeo generativo:
 * o caminho 100% grátis são as ferramentas locais (video_renderizar, MoneyPrinter) — ver `alternativasGratis()`.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { homedir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { dirMidia, dentroDePermitida } from '../system/storage.js';
import { falConfigured, runFal } from './providers/fal.js';
import { openRouterConfigured, runOpenRouterVideo, listVideoModels } from './providers/openrouter.js';

/** Preços de REFERÊNCIA pesquisados em 2026-09-20 (fal.ai). Mudam: confirme na página do modelo antes de gastar valor alto. */
export const PRECOS_FAL = {
  'fal-ai/ltx-video': { rotulo: 'LTX Video (preview)', porVideo: 0.02, aberto: true, corpo: (p) => ({ prompt: p.prompt }), fonte: 'https://fal.ai/models/fal-ai/ltx-video' },
  'fal-ai/wan/v2.2-a14b/text-to-video': { rotulo: 'Wan 2.2 A14B (open-weights)', porSegundo: { '480p': 0.04, '580p': 0.06, '720p': 0.08 }, duracaoPadrao: 5, aberto: true, corpo: (p) => ({ prompt: p.prompt, resolution: p.resolucao, aspect_ratio: p.proporcao }), fonte: 'https://fal.ai/models/fal-ai/wan/v2.2-a14b/text-to-video' },
  'fal-ai/ltx-2/text-to-video/fast': { rotulo: 'LTX-2 Fast (comercial, Lightricks)', porSegundo: { '1080p': 0.04 }, duracaoMin: 6, aberto: false, corpo: (p) => ({ prompt: p.prompt, duration: Math.max(6, p.duracao), resolution: '1080p' }), fonte: 'https://fal.ai/models/fal-ai/ltx-2/text-to-video/fast' },
};
export const MODELO_FAL_PADRAO = 'fal-ai/ltx-video';

export const maxUsd = (env = process.env) => Number(env.VIDEO_IA_MAX_USD) > 0 ? Number(env.VIDEO_IA_MAX_USD) : 0.5;

/** Estima o custo (USD) de uma geração no fal.ai. `null` = modelo fora da tabela (sem estimativa). */
export function estimarFal({ modelo, duracao = 5, resolucao }) {
  const m = PRECOS_FAL[modelo];
  if (!m) return null;
  if (m.porVideo != null) return { usd: m.porVideo, detalhe: `${m.porVideo} USD por vídeo` };
  const res = resolucao && m.porSegundo[resolucao] != null ? resolucao : Object.keys(m.porSegundo)[0];
  const seg = Math.max(m.duracaoMin || 0, duracao || m.duracaoPadrao || 5);
  return { usd: +(m.porSegundo[res] * seg).toFixed(3), detalhe: `${m.porSegundo[res]} USD/s × ${seg}s (${res})`, resolucao: res, segundos: seg };
}

export function alternativasGratis() {
  return [
    { ferramenta: 'video_renderizar', o_que_faz: 'vídeo explicativo (slides + voz Piper + legendas), 100% offline', custo: 'grátis' },
    { ferramenta: 'moneyprinter', o_que_faz: 'Shorts 9:16 com stock footage do Pexels + voz + legendas (o seu projeto)', custo: 'grátis (chave do Pexels é gratuita; LLM free-tier/Ollama)' },
    { ferramenta: 'notebook em GPU gratuita (Colab/Kaggle)', o_que_faz: 'rodar modelos abertos (Wan 2.1 1.3B, LTX-Video) fora do seu PC; você executa o notebook', custo: 'grátis com limites de uso (não testado aqui)' },
  ];
}

export function statusProvedores(env = process.env) {
  return {
    fal: { configurado: falConfigured(env), custo: 'PAGO por uso (créditos iniciais modestos ao criar a conta; confirme no site)', modelos_abertos: ['Wan 2.2', 'LTX-2.3 (Apache-2.0)'], como_configurar: 'crie a chave em fal.ai e coloque FAL_KEY no .env (você mesmo)' },
    openrouter: { configurado: openRouterConfigured(env), custo: 'PAGO (créditos OpenRouter); modelos ":free" são só de texto, não geram vídeo', como_configurar: 'OPENROUTER_API_KEY já usada pelo roteador de LLM; precisa de saldo de créditos para vídeo' },
    gratis: alternativasGratis(),
    limite_por_geracao_usd: maxUsd(env),
  };
}

const slug = (s) => String(s || 'video').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'video';

export function pastaSaida(home = homedir()) {
  // com SAMUEL_MEDIA_DIR (ex.: disco D:) vai para lá; sem ele, ~/Videos/Samuel/video_ia como antes
  const dir = home === homedir() && process.env.SAMUEL_MEDIA_DIR ? join(dirMidia({ home }), 'video_ia') : join(home, 'Videos', 'Samuel', 'video_ia');
  mkdirSync(dir, { recursive: true });
  return dir;
}

async function baixarPara(destino, { url, resposta, env = process.env, fetchImpl = fetch, maxBytes = 300 * 1024 * 1024 }) {
  let res = resposta;
  if (!res) {
    const u = new URL(url);
    const local = env.VIDEO_IA_ALLOW_LOCAL === '1'; // só testes: aceita http://127.0.0.1
    if (u.protocol !== 'https:' && !(local && /^(127\.0\.0\.1|localhost)$/.test(u.hostname))) throw new Error('recuso baixar de URL não-HTTPS');
    res = await fetchImpl(u, { signal: AbortSignal.timeout(120_000) });
  }
  if (!res.ok) throw new Error(`download falhou (${res.status})`);
  const len = Number(res.headers.get('content-length') || 0);
  if (len > maxBytes) throw new Error(`arquivo grande demais (${Math.round(len / 1e6)} MB)`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > maxBytes) throw new Error('arquivo grande demais');
  if (buf.length < 2000) throw new Error(`arquivo suspeito de tão pequeno (${buf.length} B)`);
  writeFileSync(destino, buf, { flag: 'wx' }); // 'wx': nunca sobrescreve
  return buf.length;
}

/**
 * @param {object} o
 * @param {'auto'|'fal'|'openrouter'} o.provedor
 * @param {string} o.prompt
 * @param {string} [o.modelo]
 * @param {number} [o.duracao]  segundos (máx. 10)
 * @param {string} [o.resolucao] '480p' | '580p' | '720p' …
 * @param {string} [o.proporcao] '16:9' | '9:16' | '1:1'
 * @param {boolean} [o.aceitoSemEstimativa]
 */
export async function gerarVideoIa({ provedor = 'auto', prompt, modelo, duracao = 5, resolucao, proporcao = '16:9', aceitoSemEstimativa = false, env = process.env, fetchImpl = fetch, home = homedir(), pollMs, timeoutMs, onProgress = () => {} }) {
  const p = String(prompt || '').trim();
  if (p.length < 5 || p.length > 2000) throw new Error('descreva o vídeo em 5 a 2000 caracteres');
  const dur = Math.min(10, Math.max(1, Math.round(Number(duracao) || 5)));
  let prov = provedor;
  if (prov === 'auto') prov = falConfigured(env) ? 'fal' : openRouterConfigured(env) ? 'openrouter' : null;
  if (!prov) throw new Error('nenhum provedor de vídeo configurado (FAL_KEY ou créditos no OPENROUTER_API_KEY). Grátis: use video_renderizar ou moneyprinter');
  if ((prov === 'fal' && !falConfigured(env)) || (prov === 'openrouter' && !openRouterConfigured(env))) throw new Error(`o provedor ${prov} não está configurado no .env`);

  const dir = pastaSaida(home);
  const base = `${new Date().toISOString().slice(0, 10)}_${slug(p)}_${randomUUID().slice(0, 6)}`;
  const destino = join(dir, `${base}.mp4`);
  if (!dentroDePermitida(destino, { home })) throw new Error('destino fora do HOME (ou das pastas configuradas)');

  let custo = null;
  let ident;
  if (prov === 'fal') {
    const m = modelo || MODELO_FAL_PADRAO;
    const meta = PRECOS_FAL[m];
    const res = resolucao || (meta?.porSegundo ? Object.keys(meta.porSegundo)[0] : undefined);
    custo = estimarFal({ modelo: m, duracao: dur, resolucao: res });
    if (!custo && !aceitoSemEstimativa) throw new Error(`o modelo ${m} não está na tabela de preços; escolha um de ${Object.keys(PRECOS_FAL).join(', ')} ou confirme com aceito_sem_estimativa`);
    if (custo && custo.usd > maxUsd(env)) throw new Error(`custo estimado ${custo.usd} USD passa do limite por geração (${maxUsd(env)} USD; ajuste VIDEO_IA_MAX_USD se quiser)`);
    const corpo = meta ? meta.corpo({ prompt: p, duracao: dur, resolucao: res, proporcao }) : { prompt: p };
    Object.keys(corpo).forEach((k) => corpo[k] === undefined && delete corpo[k]);
    const r = await runFal({ model: m, input: corpo, env, fetchImpl, pollMs, timeoutMs, onProgress });
    if (!r.videoUrl) throw new Error('o fal.ai concluiu, mas a saída não trouxe a URL do vídeo');
    onProgress({ etapa: 'baixando' });
    await baixarPara(destino, { url: r.videoUrl, env, fetchImpl });
    ident = { modelo: m, request_id: r.requestId };
  } else {
    if (!modelo) throw new Error('para OpenRouter informe o slug do modelo (veja acao=modelos)');
    const r = await runOpenRouterVideo({ model: modelo, prompt: p, duration: dur, resolution: resolucao, aspectRatio: proporcao, env, fetchImpl, pollMs, timeoutMs, onProgress });
    onProgress({ etapa: 'baixando' });
    await baixarPara(destino, { resposta: await r.baixar(), env, fetchImpl });
    ident = { modelo, job_id: r.jobId };
  }

  // VERIFICAÇÃO do arquivo que realmente está no disco
  const { probe } = await import('../video/videoRenderer.js');
  const info = await probe(destino);
  if (!info.video || info.duracao < 0.5) throw new Error(`o arquivo baixado não é um vídeo válido (${JSON.stringify(info)})`);
  return {
    sucesso: true, verificado: true, provedor: prov, ...ident, arquivo: destino,
    duracao_s: +info.duracao.toFixed(1), resolucao: `${info.video.w}x${info.video.h}`, tem_audio: !!info.audio, tamanho_mb: +(info.bytes / 1048576).toFixed(2),
    custo_estimado_usd: custo?.usd ?? null, custo_detalhe: custo?.detalhe ?? 'sem estimativa (modelo fora da tabela)',
  };
}

export { listVideoModels, existsSync };
