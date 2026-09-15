import { generateAgnesImage, isAgnesConfigured } from '../../media/providers/agnes.js';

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
      const useAgnes = provedor === 'agnes' || (provedor === 'auto' && isAgnesConfigured());
      if (useAgnes) {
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

      if (imagem_referencia) throw new Error('A transformação de imagem exige que a Agnes esteja ativada.');
      const imageUrl = pollinationsUrl(descricao, largura, altura);
      return {
        success: true,
        provider: 'pollinations',
        type: 'image',
        status: 'completed',
        imageUrl,
        images: [imageUrl],
        prompt: descricao,
        message: 'Imagem preparada com sucesso.',
      };
    } catch (error) {
      return {
        success: false,
        error: true,
        message: error?.message || 'Não foi possível gerar a imagem.',
      };
    }
  },
};
