import { createAgnesVideo, getAgnesConfig, getAgnesVideo, waitForAgnesVideo, isAgnesConfigured } from '../../media/providers/agnes.js';
import {
  createFreeLLMApiVideo,
  getFreeLLMApiVideo,
  isFreeLLMApiMediaConfigured,
  waitForFreeLLMApiVideo,
} from '../../media/providers/freellmapi.js';

const DURATION_FRAMES = { 3: 81, 5: 121, 10: 241, 18: 441 };

/** Emite progresso em tempo real para a interface (WS media_progress) quando disponível. */
function reportProgress(context, event) {
  try { context?.onProgress?.(event); } catch { /* progresso nunca derruba a geração */ }
}

function statusMessage(result) {
  if (result.status === 'completed') return 'Vídeo gerado com sucesso.';
  if (result.status === 'failed') return 'A geração do vídeo falhou.';
  const progress = Number.isFinite(result.progress) ? ` (${result.progress}%)` : '';
  return `O vídeo continua em produção${progress}.`;
}

export default {
  name: 'gerar_video',
  description: 'Cria um vídeo com a Agnes ou consulta seu andamento. Use quando o usuário disser “gere um vídeo”, “anime esta imagem”, “crie um reels” ou pedir o status de um vídeo. Para criar, use acao criar; para acompanhar, use acao consultar com o identificador.',
  maxRetries: 1,
  timeoutMs: (args) => args?.aguardar
    ? getAgnesConfig().pollTimeoutMs + 15_000
    : getAgnesConfig().timeoutMs + 5_000,
  parameters: {
    type: 'object',
    properties: {
      acao: { type: 'string', enum: ['criar', 'consultar'], description: 'Cria um vídeo ou consulta seu andamento.' },
      descricao: { type: 'string', description: 'Descrição da cena, movimento, câmera, luz e estilo.' },
      video_id: { type: 'string', description: 'Identificador devolvido pela Agnes ao criar o vídeo.' },
      imagem_referencia: { type: 'string', description: 'URL pública HTTPS para transformar uma imagem em vídeo.' },
      duracao: { type: 'integer', enum: [3, 5, 10, 18], description: 'Duração aproximada em segundos.' },
      largura: { type: 'integer', description: 'Largura desejada. Padrão: 1152.' },
      altura: { type: 'integer', description: 'Altura desejada. Padrão: 768.' },
      fps: { type: 'integer', description: 'Frames por segundo, entre 1 e 60. Padrão: 24.' },
      evitar: { type: 'string', description: 'Elementos que não devem aparecer no vídeo.' },
      semente: { type: 'integer', description: 'Número opcional para repetir resultados semelhantes.' },
      aguardar: { type: 'boolean', description: 'Se verdadeiro, aguarda a conclusão. Por padrão devolve o identificador imediatamente.' },
    },
    required: ['acao'],
  },

  async execute(args, context = {}) {
    try {
      const {
        acao,
        descricao,
        video_id,
        imagem_referencia,
        duracao = 5,
        largura = 1152,
        altura = 768,
        fps = 24,
        evitar,
        semente,
        aguardar = false,
      } = args || {};
      if (acao === 'consultar') {
        // Consulta na Agnes; se o id veio do FreeLLMAPI (prefixo fllm_), consulta lá.
        if (String(video_id || '').startsWith('fllm_') && isFreeLLMApiMediaConfigured()) {
          const result = await getFreeLLMApiVideo(String(video_id).slice(5), { signal: context.signal });
          return { ...result, message: statusMessage(result) };
        }
        const result = await getAgnesVideo(video_id, { signal: context.signal });
        return { ...result, message: statusMessage(result) };
      }
      if (!String(descricao || '').trim()) throw new Error('Descreva o vídeo que deseja criar.');

      // Camada 2: FreeLLMAPI — quando a Agnes não está configurada.
      if (!isAgnesConfigured() && isFreeLLMApiMediaConfigured()) {
        try {
          reportProgress(context, { tool: 'gerar_video', provider: 'freellmapi', status: 'generating', message: 'Gerando vídeo via FreeLLMAPI... isso pode levar alguns minutos.' });
          const created = await createFreeLLMApiVideo({ prompt: descricao, width: largura, height: altura, seconds: duracao }, { signal: context.signal });
          if (created.status === 'completed' && created.videoUrl) {
            return { ...created, message: 'Vídeo gerado com sucesso.' };
          }
          if (created.videoId) {
            const prefixedId = `fllm_${created.videoId}`;
            if (!aguardar) {
              return {
                ...created,
                videoId: prefixedId,
                message: `O vídeo entrou em produção. Identificador: ${prefixedId}.`,
              };
            }
            const completed = await waitForFreeLLMApiVideo(created.videoId, { signal: context.signal });
            return { ...completed, videoId: prefixedId, message: statusMessage(completed) };
          }
        } catch (mediaError) {
          if (context.signal?.aborted) throw mediaError;
          console.warn(`  [gerar_video] FreeLLMAPI falhou, seguindo para a Agnes/erro: ${mediaError.message?.slice(0, 80)}`);
          // sem FreeLLMAPI: deixa o fluxo original da Agnes tratar (e falhar com mensagem clara)
        }
      }

      const created = await createAgnesVideo({
        prompt: descricao,
        image: imagem_referencia,
        width: largura,
        height: altura,
        numFrames: DURATION_FRAMES[duracao] || 121,
        frameRate: fps,
        negativePrompt: evitar,
        seed: semente,
      }, { signal: context.signal });
      if (!aguardar) {
        reportProgress(context, { tool: 'gerar_video', provider: 'agnes', status: 'queued', message: 'Vídeo entrou em produção na Agnes.' });
        return {
          ...created,
          message: `O vídeo entrou em produção. Identificador: ${created.videoId}.`,
        };
      }
      const completed = await waitForAgnesVideo(created.videoId, { signal: context.signal });
      return { ...completed, message: statusMessage(completed) };
    } catch (error) {
      return {
        success: false,
        error: true,
        message: (error?.message || 'Não foi possível processar o vídeo.') + ' Alternativas que funcionam sem essa Agnes: video_renderizar (vídeo explicativo com slides + voz, grátis, offline), moneyprinter (Shorts com stock footage) e video_ia (nuvem paga, com trava de custo).',
      };
    }
  },
};
