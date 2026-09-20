/**
 * Tool: moneyprinter
 * Opera o MoneyPrinter do usuário (fila de geração de YouTube Shorts) pela API local :8080.
 * Nunca liga a publicação automática no YouTube (ação pública): só gera o arquivo. O resultado é VERIFICADO com ffprobe.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { getApp, appDir } from '../../system/externalApps.js';

const BASE = () => (process.env.MONEYPRINTER_URL || 'http://127.0.0.1:8080').replace(/\/+$/, '');

async function api(path, { method = 'GET', body, timeout = 15000 } = {}) {
  const r = await fetch(BASE() + path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(timeout),
  });
  const json = await r.json().catch(() => ({}));
  return { status: r.status, json };
}

const OFFLINE = { sucesso: false, api_no_ar: false, aviso: 'A API do MoneyPrinter (porta 8080) não está respondendo. Use apps_externas action=iniciar id=moneyprinter e tente de novo.' };

async function verificarVideo(caminho) {
  if (!caminho || !existsSync(caminho)) return { existe: false };
  try {
    const { probe } = await import('../../video/videoRenderer.js');
    const p = await probe(caminho);
    return { existe: true, verificado: !!(p.video && p.audio && p.duracao > 1), duracao_s: +p.duracao.toFixed(1), tamanho_mb: +(p.bytes / 1048576).toFixed(2), resolucao: p.video ? `${p.video.w}x${p.video.h}` : null, tem_audio: !!p.audio };
  } catch (e) {
    return { existe: true, verificado: false, aviso: `arquivo existe mas não consegui inspecionar: ${e.message}` };
  }
}

export default {
  name: 'moneyprinter',
  description:
    'Gera YouTube Shorts (9:16) no MoneyPrinter do usuário a partir de um tema: roteiro por LLM, voz, stock footage e legendas. Ações: status (API no ar? modelos), gerar (enfileira um job e devolve o jobId), job (estado + últimos eventos; quando concluído verifica o arquivo), cancelar, ultimo_video (verifica o output.mp4 mais recente). ' +
    'A API precisa estar rodando (apps_externas iniciar moneyprinter). Um job leva minutos: enfileirar NÃO é o vídeo pronto — só diga "pronto" quando job=completed e o arquivo verificado. Nunca publica no YouTube.',
  parameters: {
    type: 'object',
    properties: {
      action: { type: 'string', enum: ['status', 'gerar', 'job', 'cancelar', 'ultimo_video'], description: 'O que fazer' },
      tema: { type: 'string', description: 'Para gerar: assunto do Short (3–300 caracteres)' },
      paragrafos: { type: 'number', description: 'Para gerar: nº de parágrafos do roteiro (1–5; padrão 1)' },
      instrucao_extra: { type: 'string', description: 'Para gerar: instrução adicional ao roteirista (opcional)' },
      voz: { type: 'string', description: 'Para gerar: voz do TTS do MoneyPrinter (opcional)' },
      modelo: { type: 'string', description: 'Para gerar: modelo Ollama (opcional; vide status)' },
      musica: { type: 'boolean', description: 'Para gerar: mistura música de fundo de Songs/ (padrão false)' },
      job_id: { type: 'string', description: 'Para job/cancelar: id devolvido por gerar' },
    },
    required: ['action'],
  },

  async execute({ action = 'status', tema, paragrafos, instrucao_extra, voz, modelo, musica, job_id } = {}) {
    try {
      if (action === 'ultimo_video') {
        const arq = join(appDir(getApp('moneyprinter')), 'output.mp4');
        return { sucesso: true, arquivo: arq, ...(await verificarVideo(arq)) };
      }

      let vivo = true;
      try { await api('/api/models', { timeout: 4000 }); } catch { vivo = false; }
      if (!vivo) return OFFLINE;

      if (action === 'status') {
        const { json } = await api('/api/models');
        return { sucesso: true, api_no_ar: true, modelos: json.models || [], modelo_padrao: json.default || null };
      }

      if (action === 'gerar') {
        const t = String(tema || '').trim();
        if (t.length < 3 || t.length > 300) return { sucesso: false, error: 'informe o tema (3 a 300 caracteres)' };
        const payload = {
          videoSubject: t,
          paragraphNumber: Math.min(5, Math.max(1, Math.round(Number(paragrafos) || 1))),
          useMusic: !!musica,
          automateYoutubeUpload: false, // ação pública: nunca automática
          ...(instrucao_extra ? { customPrompt: String(instrucao_extra).slice(0, 500) } : {}),
          ...(voz ? { voice: String(voz).slice(0, 40) } : {}),
          ...(modelo ? { aiModel: String(modelo).slice(0, 80) } : {}),
        };
        const { status, json } = await api('/api/generate', { method: 'POST', body: payload });
        if (status !== 200 || !json.jobId) return { sucesso: false, error: json.message || `API respondeu ${status}` };
        await new Promise((r) => setTimeout(r, 2500));
        const j = (await api(`/api/jobs/${encodeURIComponent(json.jobId)}`)).json.job;
        return { sucesso: true, enfileirado: true, video_pronto: false, job_id: json.jobId, estado: j?.state || 'desconhecido', proximo_passo: 'Leva alguns minutos. Consulte com action=job e este job_id; só é vídeo quando o estado for concluído e o arquivo verificado.' };
      }

      if (!job_id) return { sucesso: false, error: 'informe job_id' };
      const id = encodeURIComponent(String(job_id));

      if (action === 'cancelar') {
        const { status, json } = await api(`/api/jobs/${id}/cancel`, { method: 'POST' });
        return { sucesso: status === 200, mensagem: json.message };
      }

      if (action === 'job') {
        const { status, json } = await api(`/api/jobs/${id}`);
        if (status === 404) return { sucesso: false, error: 'job não encontrado' };
        const j = json.job;
        const ev = (await api(`/api/jobs/${id}/events?after=0`)).json.events || [];
        const out = { sucesso: true, job_id: job_id, estado: j.state, erro: j.errorMessage || null, ultimos_eventos: ev.slice(-6).map((e) => `${e.level || ''} ${e.message}`.trim()) };
        if (j.resultPath) out.arquivo = { caminho: j.resultPath, ...(await verificarVideo(j.resultPath)) };
        out.video_pronto = !!(out.arquivo?.verificado);
        return out;
      }
      return { sucesso: false, error: `action desconhecida: ${action}` };
    } catch (e) {
      return { sucesso: false, error: e.message };
    }
  },
};
