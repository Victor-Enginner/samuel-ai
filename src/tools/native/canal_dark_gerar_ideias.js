/**
 * Tool: canal_dark_gerar_ideias
 * Gera ideias estruturadas para videos faceless/dark sem criar arquivos.
 */

function clampNumber(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function makeIdeas({ nicho, quantidade, plataforma }) {
  const base = String(nicho || 'curiosidades misteriosas').trim();
  const isShort = /short|reels|tiktok/i.test(plataforma || '');
  const templates = [
    ['misterio', `5 detalhes sobre ${base} que quase ninguem percebe`],
    ['curiosidade', `O lado escondido de ${base}`],
    ['explicacao', `${base}: o detalhe que muda toda a historia`],
    ['tensao', `3 fatos sobre ${base} que parecem mentira`],
    ['mito vs fato', `A verdade por tras de ${base}`],
    ['alerta', `O erro que todo mundo comete ao falar de ${base}`],
    ['lista', `7 coisas estranhas envolvendo ${base}`],
    ['historia', `A historia esquecida de ${base}`],
    ['comparacao', `${base}: expectativa contra realidade`],
    ['pergunta', `E se tudo que voce sabe sobre ${base} estiver incompleto?`],
    ['prova visual', `${base} explicado com imagens em 60 segundos`],
    ['continuidade', `A parte 2 que faltava sobre ${base}`],
  ];

  return templates.slice(0, quantidade).map(([angulo, titulo], index) => ({
    id: index + 1,
    titulo,
    angulo,
    formato: isShort ? 'shorts' : (index % 3 === 0 ? 'video longo' : 'shorts'),
    gancho: `Voce provavelmente ja ouviu falar de ${base}, mas esse detalhe quase nunca aparece.`,
    promessa: `Entregar uma curiosidade clara sobre ${base} com ritmo rapido e visual forte.`,
  }));
}

export default {
  name: 'canal_dark_gerar_ideias',
  description: 'Gera ideias estruturadas para videos faceless/canal dark por nicho, com titulo, angulo, formato, gancho e promessa. Use antes de criar pacote de video quando o usuario ainda nao tem tema definido.',
  parameters: {
    type: 'object',
    properties: {
      nicho: {
        type: 'string',
        description: 'Nicho ou assunto. Ex: tecnologia, misterio, oceano, historias reais, curiosidades.',
      },
      quantidade: {
        type: 'number',
        description: 'Quantidade de ideias. Padrao 10, maximo 12.',
      },
      plataforma: {
        type: 'string',
        description: 'Plataforma alvo. Ex: shorts, youtube, reels, tiktok.',
      },
    },
    required: ['nicho'],
  },

  async execute({ nicho, quantidade = 10, plataforma = 'shorts' }) {
    if (!nicho || String(nicho).trim().length < 3) {
      return { error: 'Informe um nicho com pelo menos 3 caracteres.' };
    }

    const total = clampNumber(quantidade, 1, 12, 10);
    const ideias = makeIdeas({ nicho, quantidade: total, plataforma });
    const message = ideias
      .map(i => `${i.id}. ${i.titulo} (${i.angulo})`)
      .join('\n');

    return {
      success: true,
      nicho,
      plataforma,
      total: ideias.length,
      ideias,
      message,
    };
  },
};
