import { generateAgnesImage, isAgnesConfigured } from '../../media/providers/agnes.js';
import { generateFreeLLMApiImage, isFreeLLMApiMediaConfigured } from '../../media/providers/freellmapi.js';
import { generateCloudflareImage, isCloudflareMediaConfigured } from '../../media/providers/cloudflare.js';

/** Emite progresso em tempo real para a interface (WS media_progress) quando disponível. */
function reportProgress(context, event) {
  try { context?.onProgress?.(event); } catch { /* progresso nunca derruba a geração */ }
}

const RATIOS = [
  ['1:1', 1], ['3:4', 3 / 4], ['4:3', 4 / 3], ['16:9', 16 / 9],
  ['9:16', 9 / 16], ['2:3', 2 / 3], ['3:2', 3 / 2], ['21:9', 21 / 9],
];

function nearestRatio(width, height) {
  const value = Number(width) / Number(height);
  if (!Number.isFinite(value) || value <= 0) return '1:1';
  return RATIOS.reduce((best, item) => Math.abs(item[1] - value) < Math.abs(best[1] - value) ? item : best)[0];
}

function pollinationsUrl(descricao, largura, altura) {
  const width = Math.min(2048, Math.max(256, Math.round(Number(largura) || 768)));
  const height = Math.min(2048, Math.max(256, Math.round(Number(altura) || 512)));
  const encoded = encodeURIComponent(String(descricao).trim());
  return `https://image.pollinations.ai/prompt/${encoded}?width=${width}&height=${height}&nologo=true&seed=${Date.now()}`;
}

export default {
  name: 'gerar_imagem',
  description: 'Gera ou transforma uma imagem. Use quando o usuário disser “crie uma imagem”, “gere uma foto”, “faça uma arte” ou pedir para editar uma imagem de referência. Usa Agnes quando ativada e mantém geração alternativa quando ela ainda não estiver configurada.',
  maxRetries: 1,
  parameters: {
    type: 'object',
    properties: {
      descricao: {
        type: 'string',
        description: 'Descrição detalhada da imagem desejada, em português ou inglês.',
      },
      largura: { type: 'number', description: 'Largura aproximada em pixels para o modo alternativo.' },
      altura: { type: 'number', description: 'Altura aproximada em pixels para o modo alternativo.' },
      qualidade: { type: 'string', enum: ['1K', '2K', '3K', '4K'], description: 'Qualidade da imagem Agnes. Padrão: 1K.' },
      proporcao: { type: 'string', enum: ['1:1', '3:4', '4:3', '16:9', '9:16', '2:3', '3:2', '21:9'], description: 'Proporção desejada.' },
      imagem_referencia: { type: 'string', description: 'URL pública HTTPS ou Data URI da imagem que deve ser transformada.' },
      provedor: { type: 'string', enum: ['auto', 'agnes', 'alternativo'], description: 'Origem da geração. Use auto por padrão.' },
    },
    required: ['descricao'],
  },

  async execute(args, context = {}) {
    try {
      const {
        descricao,
        largura = 768,
        altura = 512,
        qualidade = '1K',
        proporcao,
        imagem_referencia,
        provedor = 'auto',
      } = args || {};
      // ═══ CASCATA DE MÍDIA 100% FREE (2026-09-18) ═══
      // Orem: FreeLLMAPI (proxy local) → Cloudflare Workers AI (10k neurons/dia)
      // → Agnes SÓ se o usuário pedir explicitamente (provedor='agnes').
      // Sem Pollinations, sem Groq/Gemini, sem custo, sem queimar rate limit de LLM.

      // Camada 1: FreeLLMAPI (mesmo proxy dos LLMs free)
      if (provedor !== 'agnes' && provedor !== 'alternativo' && isFreeLLMApiMediaConfigured()) {
        try {
          reportProgress(context, { tool: 'gerar_imagem', provider: 'freellmapi', status: 'generating', message: 'Gerando imagem via FreeLLMAPI...' });
          const result = await generateFreeLLMApiImage({ prompt: descricao }, { signal: context.signal });
          return {
            ...result,
            images: [result.imageUrl],
            message: imagem_referencia ? 'Imagem transformada com sucesso.' : 'Imagem gerada com sucesso.',
          };
        } catch (mediaError) {
          if (context.signal?.aborted) throw mediaError;
          console.warn(`  [gerar_imagem] FreeLLMAPI falhou: ${mediaError.message?.slice(0, 80)}`);
        }
      }

      // Camada 2: Cloudflare Workers AI — free tier generativo (10k neurons/dia)
      if (provedor !== 'agnes' && provedor !== 'alternativo' && isCloudflareMediaConfigured()) {
        try {
          reportProgress(context, { tool: 'gerar_imagem', provider: 'cloudflare', status: 'generating', message: 'Gerando imagem via Cloudflare Workers AI...' });
          const result = await generateCloudflareImage({ prompt: descricao }, { signal: context.signal });
          return {
            ...result,
            images: [result.imageUrl],
            message: imagem_referencia ? 'Imagem transformada com sucesso.' : 'Imagem gerada com sucesso.',
          };
        } catch (mediaError) {
          if (context.signal?.aborted) throw mediaError;
          console.warn(`  [gerar_imagem] Cloudflare falhou: ${mediaError.message?.slice(0, 80)}`);
        }
      }

      // Opt-in explícito: Agnes só quando o usuário pede provedor='agnes'
      if (provedor === 'agnes' && isAgnesConfigured()) {
        reportProgress(context, { tool: 'gerar_imagem', provider: 'agnes', status: 'generating', message: 'Gerando imagem com a Agnes...' });
        const result = await generateAgnesImage({
          prompt: descricao,
          size: qualidade,
          ratio: proporcao || nearestRatio(largura, altura),
          image: imagem_referencia,
        }, { signal: context.signal });
        return {
          ...result,
          prompt: descricao,
          message: imagem_referencia ? 'Imagem transformada com sucesso.' : 'Imagem gerada com sucesso.',
        };
      }

      if (imagem_referencia) throw new Error('A transformação de imagem exige que a Agnes esteja ativada (provedor=agnes).');

      // Nenhuma camada disponível — mensagem clara em vez de fallback silencioso.
      throw new Error(
        'Nenhum motor de imagem disponível. Configure o FreeLLMAPI (FREELLMAPI_URL) '
        + 'ou a Cloudflare Workers AI (CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID) no .env.'
      );
    } catch (error) {
      return {
        success: false,
        error: true,
        message: error?.message || 'Não foi possível gerar a imagem.',
      };
    }
  },
};
