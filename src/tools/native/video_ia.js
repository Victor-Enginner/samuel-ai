/**
 * Tool: video_ia
 * Vídeo GENERATIVO por IA em nuvem (fal.ai / OpenRouter), com trava de custo e arquivo verificado.
 * Não existe vídeo generativo grátis em nuvem: para 100% grátis use video_renderizar (slides+voz) ou moneyprinter (stock footage).
 */
import { gerarVideoIa, estimarFal, PRECOS_FAL, statusProvedores, alternativasGratis, listVideoModels, maxUsd } from '../../media/videoIa.js';

export default {
  name: 'video_ia',
  description:
    'Gera um vídeo com IA generativa (texto→vídeo) em provedores de nuvem: fal.ai (modelos abertos como Wan 2.2/LTX, barato) ou OpenRouter (Veo/Wan/Seedance…). É PAGO por uso: sempre rode action=estimar antes e diga o custo ao usuário. ' +
    'action=status (o que está configurado e as alternativas GRÁTIS), modelos (tabela/preços), estimar, gerar (baixa o MP4 em ~/Videos/Samuel/video_ia e verifica com ffprobe). ' +
    'Para vídeo gratuito use video_renderizar ou moneyprinter. Nunca peça chaves ao usuário: elas ficam no .env dele.',
  parameters: {
    type: 'object',
    properties: {
      action: { type: 'string', enum: ['status', 'modelos', 'estimar', 'gerar'], description: 'O que fazer' },
      provedor: { type: 'string', enum: ['auto', 'fal', 'openrouter'], description: 'Padrão auto (fal se houver FAL_KEY; senão OpenRouter)' },
      prompt: { type: 'string', description: 'Descrição da cena, movimento, câmera, luz e estilo (em inglês costuma render melhor)' },
      modelo: { type: 'string', description: 'fal: id (ex. fal-ai/ltx-video); OpenRouter: slug (veja action=modelos)' },
      duracao: { type: 'number', description: 'Segundos (1–10; padrão 5)' },
      resolucao: { type: 'string', description: 'Ex.: 480p, 720p (depende do modelo)' },
      proporcao: { type: 'string', enum: ['16:9', '9:16', '1:1'], description: 'Padrão 16:9' },
      aceito_sem_estimativa: { type: 'boolean', description: 'Só com consentimento explícito do usuário: permite modelo fora da tabela de preços' },
    },
    required: ['action'],
  },
  timeoutMs: (a) => (a?.action === 'gerar' ? 12 * 60_000 : 60_000),

  async execute(params = {}) {
    try {
      const { action = 'status' } = params;
      if (action === 'status') return { sucesso: true, ...statusProvedores() };

      if (action === 'modelos') {
        const out = { sucesso: true, fal: Object.entries(PRECOS_FAL).map(([id, m]) => ({ id, nome: m.rotulo, aberto: m.aberto, preco: m.porVideo != null ? `${m.porVideo} USD/vídeo` : m.porSegundo, fonte: m.fonte })), precos_de_referencia_em: '2026-09-20', aviso: 'Preços mudam; confirme na página do modelo.' };
        if (params.provedor === 'openrouter') {
          try { out.openrouter = await listVideoModels(); } catch (e) { out.openrouter_erro = e.message; }
        }
        return out;
      }

      if (action === 'estimar') {
        if ((params.provedor || 'auto') === 'openrouter') return { sucesso: true, aviso: 'OpenRouter: veja pricing_skus em action=modelos provedor=openrouter; o valor final é cobrado nos seus créditos.' };
        const e = estimarFal({ modelo: params.modelo || 'fal-ai/ltx-video', duracao: Number(params.duracao) || 5, resolucao: params.resolucao });
        return e
          ? { sucesso: true, custo_estimado_usd: e.usd, detalhe: e.detalhe, limite_por_geracao_usd: maxUsd(), passa_do_limite: e.usd > maxUsd(), aviso: 'Preço de referência (2026-09-20); confirme no site do modelo.' }
          : { sucesso: false, error: 'modelo fora da tabela: sem estimativa' };
      }

      if (action === 'gerar') {
        return await gerarVideoIa({
          provedor: params.provedor || 'auto', prompt: params.prompt, modelo: params.modelo,
          duracao: params.duracao, resolucao: params.resolucao, proporcao: params.proporcao,
          aceitoSemEstimativa: !!params.aceito_sem_estimativa,
        });
      }
      return { sucesso: false, error: `action desconhecida: ${action}` };
    } catch (e) {
      return { sucesso: false, verificado: false, error: e.message, alternativas_gratis: /configurado|provedor/i.test(e.message) ? alternativasGratis() : undefined };
    }
  },
};
