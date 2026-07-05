export default {
  name: 'gerar_imagem',
  description: 'Gera uma imagem a partir de uma descrição em texto usando a API Pollinations. Use quando o usuário pedir para criar, gerar ou desenhar uma imagem.',
  parameters: {
    type: 'object',
    properties: {
      descricao: {
        type: 'string',
        description: 'Descrição detalhada da imagem a ser gerada (em português ou inglês)',
      },
      largura: {
        type: 'number',
        description: 'Largura em pixels (padrão: 768)',
      },
      altura: {
        type: 'number',
        description: 'Altura em pixels (padrão: 512)',
      },
    },
    required: ['descricao'],
  },

  async execute({ descricao, largura = 768, altura = 512 }) {
    const encoded = encodeURIComponent(descricao);
    const imageUrl = `https://image.pollinations.ai/prompt/${encoded}?width=${largura}&height=${altura}&nologo=true&seed=${Date.now()}`;

    return {
      success: true,
      imageUrl,
      prompt: descricao,
      message: `Imagem gerada com sucesso para: "${descricao}"`,
    };
  },
};
