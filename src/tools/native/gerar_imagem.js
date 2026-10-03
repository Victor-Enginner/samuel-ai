import { generateAgnesImage, isAgnesConfigured } from '../../media/providers/agnes.js';
import { generateFreeLLMApiImage, isFreeLLMApiMediaConfigured } from '../../media/providers/freellmapi.js';
import { generateCloudflareImage, isCloudflareMediaConfigured } from '../../media/providers/cloudflare.js';
import { readFileSync, statSync } from 'node:fs';
import { gerarImagemLocal, motivoLocalIndisponivel } from './imagem_local.js';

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
  timeoutMs: () => 25 * 60_000, // a geração LOCAL em GPU antiga pode levar minutos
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

      const diagnostico = []; // por que cada camada não serviu (para a mensagem final ser honesta)

      // Camada 0: LOCAL — Z-Image-Turbo (Apache-2.0) + stable-diffusion.cpp/Vulkan no PC do usuário: grátis, offline, sem chave
      if (provedor !== 'agnes' && provedor !== 'alternativo' && !imagem_referencia) {
        const motivo = motivoLocalIndisponivel();
        if (!motivo) {
          reportProgress(context, { tool: 'gerar_imagem', provider: 'local', status: 'generating', message: 'Gerando a imagem aqui no seu PC (grátis, offline). Pode levar alguns minutos…' });
          const r = await gerarImagemLocal({ prompt: descricao, largura, altura });
          if (r.sucesso) {
            const bytes = statSync(r.arquivo).size;
            return {
              success: true, provider: 'local', type: 'image', status: 'completed', prompt: descricao,
              arquivo: r.arquivo, largura: r.largura, altura: r.altura, segundos: r.segundos, modelo: r.modelo,
              imageUrl: bytes < 3_000_000 ? `data:image/png;base64,${readFileSync(r.arquivo).toString('base64')}` : undefined,
              images: bytes < 3_000_000 ? [`data:image/png;base64,${readFileSync(r.arquivo).toString('base64')}`] : [],
              message: `Imagem gerada localmente em ${r.segundos}s e salva em ${r.arquivo}.`,
            };
          }
          diagnostico.push(`local: falhou (${r.error || r.aviso})`);
        } else diagnostico.push(`local: ${motivo}`);
      }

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
          diagnostico.push(`FreeLLMAPI: ${/fetch failed|ECONNREFUSED|conectar/i.test(mediaError.message || '') ? 'o serviço não está rodando (npm run freellmapi)' : String(mediaError.message).slice(0, 80)}`);
        }
      } else if (provedor !== 'agnes' && provedor !== 'alternativo') diagnostico.push('FreeLLMAPI: FREELLMAPI_URL não configurada');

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
          diagnostico.push(`Cloudflare: ${String(mediaError.message).slice(0, 80)}`);
        }
      } else if (provedor !== 'agnes' && provedor !== 'alternativo') diagnostico.push('Cloudflare: sem CLOUDFLARE_API_TOKEN/CLOUDFLARE_ACCOUNT_ID (chave gratuita em cloudflare.com)');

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
      diagnostico.push('Agnes: só é usada se você pedir explicitamente (provedor=agnes)');
      throw new Error(
        'Nenhum motor de imagem funcionou agora. Situação de cada um → ' + diagnostico.join(' | ') + '. '
        + 'O caminho grátis e aberto é o local (Z-Image-Turbo); assim que os modelos terminarem de baixar ele passa a gerar sozinho.'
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
