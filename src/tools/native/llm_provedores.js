/**
 * Tool: llm_provedores
 * Diz a verdade sobre os provedores de LLM gratuitos/baratos do Samuel: quais chaves existem, quanto da cota gratuita já foi usada hoje,
 * o que morreu no catálogo, quais modelos são de graça no TokenRouter e quantos tokens dá para esperar (números de REFERÊNCIA).
 * Somente leitura — nunca mostra chaves.
 */
import { atualizarCatalogo, cota, estimativaDeCapacidade, OR_FREE, NVIDIA } from '../../llm/freeModels.js';
import { getChainForProfile, listProviders, _tokenRouterSemSaldo } from '../../llm/router.js';

const tem = (k) => !!String(process.env[k] || '').trim();

export function relatorioLocal() {
  const provs = listProviders();
  const ativos = (prefixo) => provs.filter((p) => p.name.startsWith(prefixo) && p.available).length;
  const cadeias = {};
  for (const perfil of ['fast', 'tools', 'complex', 'reasoning', 'code', 'vision']) cadeias[perfil] = getChainForProfile(perfil).map((p) => p.name);
  return {
    chaves: { GROQ: tem('GROQ_API_KEY') || tem('LLM_API_KEY'), GEMINI: tem('GEMINI_API_KEY'), MISTRAL: tem('MISTRAL_API_KEY'), CEREBRAS: tem('CEREBRAS_API_KEY'), OPENROUTER: tem('OPENROUTER_API_KEY'), NVIDIA: tem('NVIDIA_API_KEY'), TOKENROUTER: tem('TOKENROUTER_API_KEY') },
    modelos_disponiveis_agora: { openrouter_free: ativos('or_'), nvidia_nim: ativos('nv_'), tokenrouter: ativos('tokenrouter') },
    cota_gratuita_hoje: cota.estado(),
    tokenrouter: { sem_saldo_detectado: _tokenRouterSemSaldo(), pago_permitido: process.env.TOKENROUTER_ALLOW_PAID === '1', nota: 'gateway pago por token; com saldo US$0 recusa até modelos gratuitos (verificado 2026-09-20)' },
    cadeias_ativas: cadeias,
    falta_configurar: [
      !tem('NVIDIA_API_KEY') && 'NVIDIA_API_KEY (grátis em build.nvidia.com → Settings → API Keys; ~40 req/min, cota própria) — abre ' + Object.keys(NVIDIA).length + ' modelos, incluindo Kimi K3, Nemotron Ultra 550B, DeepSeek V4, GLM 5.3',
      !tem('CEREBRAS_API_KEY') && 'CEREBRAS_API_KEY (opcional; tier gratuito/crédito muda com frequência)',
    ].filter(Boolean),
  };
}

export default {
  name: 'llm_provedores',
  description:
    'Situação dos provedores de LLM gratuitos/baratos (OpenRouter :free, NVIDIA NIM, TokenRouter, Groq…): chaves configuradas, cota gratuita usada hoje, modelos mortos no catálogo, o que é grátis no TokenRouter e a estimativa honesta de tokens por dia. ' +
    'action=status (local, instantâneo), sincronizar (consulta as listas públicas — só leitura), capacidade (estimativa de tokens/dia). Nunca mostra chaves. Diga ao usuário que os limites são de referência e mudam.',
  parameters: {
    type: 'object',
    properties: { action: { type: 'string', enum: ['status', 'sincronizar', 'capacidade'], description: 'O que consultar' } },
    required: ['action'],
  },
  timeoutMs: () => 90_000,

  async execute({ action = 'status' } = {}) {
    try {
      if (action === 'status') return { sucesso: true, ...relatorioLocal() };
      if (action === 'capacidade') return { sucesso: true, ...estimativaDeCapacidade(), aviso: 'números de referência (2026-09-20); não são garantia' };
      if (action === 'sincronizar') {
        const c = await atualizarCatalogo();
        return {
          sucesso: c.erros.length === 0, ...c,
          resumo: {
            openrouter_gratuitos_vivos: c.openrouter?.gratuitos.length ?? null,
            openrouter_configurados_mortos: c.openrouter?.configurados_mortos.length ?? null,
            nvidia_modelos_listados: c.nvidia?.total ?? null,
            nvidia_configurados_mortos: c.nvidia?.configurados_mortos.length ?? null,
            tokenrouter_gratis: c.tokenrouter?.gratis ?? null,
            configurados_no_samuel: { openrouter: Object.keys(OR_FREE).length, nvidia: Object.keys(NVIDIA).length },
          },
        };
      }
      return { sucesso: false, error: `action desconhecida: ${action}` };
    } catch (e) {
      return { sucesso: false, error: e.message };
    }
  },
};
