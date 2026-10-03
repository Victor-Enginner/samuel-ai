/**
 * freeModels — fonte ÚNICA dos modelos gratuitos/baratos (OpenRouter :free, NVIDIA NIM, TokenRouter) + controle de cota + auditoria do catálogo.
 *
 * Por que existe (achados de 2026-09-20, verificados nas APIs públicas):
 *  • 13 dos 15 modelos ":free" que o roteador usava NÃO existem mais no OpenRouter (deepseek-r1:free, llama-3.3-70b:free…):
 *    cada um custava uma tentativa perdida + timeout antes de cair no próximo. Aqui só entram IDs presentes na lista viva.
 *  • A cota gratuita do OpenRouter é POR CONTA (não por modelo): 20 req/min e 50 req/dia (1000/dia após ter comprado US$10 uma vez).
 *    Ter muitos modelos :free NÃO multiplica a cota — quem multiplica são provedores DIFERENTES (NVIDIA, Groq, Mistral, Gemini…).
 *  • TokenRouter é um gateway PAGO por token (o Kimi K3 custa ~US$3/US$15 por milhão de tokens); só 3 modelos dele são de graça.
 *
 * Limites são de REFERÊNCIA (pesquisados em 2026-09-20; mudam quase todo mês) e ajustáveis por .env.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const DATA = join(ROOT, 'data');

// ── modelos ──────────────────────────────────────────────────────────────────────
/** OpenRouter :free — todos presentes na lista viva de 2026-09-20. `nome` é o nome do provider no roteador. */
export const OR_FREE = {
  or_nemotron_ultra:     { model: 'nvidia/nemotron-3-ultra-550b-a55b:free', tier: 'reasoning' },
  or_nemotron_super:     { model: 'nvidia/nemotron-3-super-120b-a12b:free', tier: 'capable' },
  or_nemotron_lightning: { model: 'nvidia/nemotron-3.5-lightning:free', tier: 'fast' },
  or_gemma4_31b:         { model: 'google/gemma-4-31b-it:free', tier: 'capable' },
  or_gemma4_26b:         { model: 'google/gemma-4-26b-a4b-it:free', tier: 'fast' },
  or_qwen3_30b:          { model: 'qwen/qwen3.8-27b:free', tier: 'fast' }, // nome histórico mantido (testes/rotas); aponta p/ o Qwen atual
  or_inkling:            { model: 'thinkingmachines/inkling:free', tier: 'reasoning' },
  or_nex_pro:            { model: 'nex-agi/nex-n2.5-pro:free', tier: 'tools' },
  or_laguna:             { model: 'poolside/laguna-s-2.1:free', tier: 'code' },
  or_north_code:         { model: 'cohere/north-mini-code:free', tier: 'code' },
  or_auto_free:          { model: 'openrouter/free', tier: 'auto' }, // absorve mudanças do catálogo
};

/**
 * NVIDIA NIM (build.nvidia.com) — IDs conferidos na lista pública /v1/models e TESTADOS com chave real em 2026-09-20.
 * `ms` = latência medida de uma resposta curta. O roteador espera só 10 s por provedor (LLM_PROVIDER_TIMEOUT_MS), então
 * os lentos (> 10 s) NÃO entram nas cadeias de chat: funcionam, mas só serviriam para tarefa em segundo plano.
 * Function-calling verificado (abre_programa com argumento correto) em nemotron_super, gptoss20, gemma4 e nemotron_ultra.
 */
export const NVIDIA = {
  nv_gptoss20:       { model: 'openai/gpt-oss-20b', tier: 'fast', ms: 700 },
  nv_nemotron_super: { model: 'nvidia/nemotron-3-super-120b-a12b', tier: 'tools', ms: 1800 },
  nv_gemma4:         { model: 'google/gemma-4-31b-it', tier: 'capable', ms: 1600 },
  nv_nemotron_ultra: { model: 'nvidia/nemotron-3-ultra-550b-a55b', tier: 'reasoning', ms: 4800 },
  // LENTOS (fila do tier gratuito): respondem, mas em 20–70 s → fora das cadeias de chat
  nv_glm53:          { model: 'z-ai/glm-5.3', tier: 'capable', ms: 21000, lento: true },
  nv_lightning:      { model: 'nvidia/nemotron-3.5-lightning-30b-a3b', tier: 'fast', ms: 22000, lento: true }, // "pensa" muito antes de responder
  nv_deepseek_v4:    { model: 'deepseek-ai/deepseek-v4-flash-0731', tier: 'capable', ms: 64000, lento: true },
  nv_kimi_k3:        { model: 'moonshotai/kimi-k3', tier: 'top', ms: 70000, lento: true },
  nv_vision:         { model: 'meta/llama-3.2-90b-vision-instruct', tier: 'vision' }, // não testado com imagem
  // REMOVIDO: mistralai/mistral-large-2-instruct → HTTP 404 "Function not found for account" (não liberado na sua conta)
};
export const NVIDIA_BASE = 'https://integrate.api.nvidia.com/v1';

/** TokenRouter (gateway new-api). free = ratio 0 na tabela pública; pago só com TOKENROUTER_ALLOW_PAID=1. */
export const TOKENROUTER = {
  tokenrouter_free:   { model: 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free', tier: 'fast', pago: false },
  tokenrouter_gptoss: { model: 'openai/gpt-oss-120b', tier: 'capable', pago: true, usdPorMilhao: { entrada: 0.039, saida: 0.18 } },
};
export const tokenRouterPagoPermitido = (env = process.env) => env.TOKENROUTER_ALLOW_PAID === '1';

// ── cota ─────────────────────────────────────────────────────────────────────────
const int = (v, d) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.floor(Number(v)) : d);

/** Limites de referência por GRUPO de cota (o OpenRouter free é um grupo só, para todos os :free). */
export function limitesPadrao(env = process.env) {
  return {
    openrouter_free: { rpm: 20, rpd: int(env.OPENROUTER_FREE_RPD, 50) }, // 1000 depois de comprar US$10 uma vez: OPENROUTER_FREE_RPD=1000
    nvidia: { rpm: int(env.NVIDIA_RPM, 40), rpd: int(env.NVIDIA_RPD, 1000) },
  };
}

export const grupoDeProvider = (nome) => (nome in OR_FREE ? 'openrouter_free' : nome in NVIDIA ? 'nvidia' : null);

const diaLocal = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

export function criarCota({ arquivo = null, limites = limitesPadrao, agora = Date.now } = {}) {
  let dia = diaLocal(agora());
  const porDia = {};          // { grupo: n }
  const janela = {};          // { grupo: [timestamps] }
  if (arquivo && existsSync(arquivo)) {
    try { const j = JSON.parse(readFileSync(arquivo, 'utf8')); if (j.dia === dia) Object.assign(porDia, j.porDia || {}); } catch { /* recomeça */ }
  }
  let sujo = false;
  const salvar = () => {
    if (!arquivo || !sujo) return;
    sujo = false;
    try { mkdirSync(dirname(arquivo), { recursive: true }); writeFileSync(arquivo, JSON.stringify({ dia, porDia }, null, 2)); } catch { /* cota é conveniência, nunca derruba o roteador */ }
  };
  const rolar = () => { const d = diaLocal(agora()); if (d !== dia) { dia = d; for (const k of Object.keys(porDia)) delete porDia[k]; sujo = true; } };
  const recentes = (g) => { const t = agora(); return (janela[g] = (janela[g] || []).filter((x) => t - x < 60_000)); };

  return {
    podeUsar(grupo) {
      if (!grupo) return true;
      rolar();
      const l = limites()[grupo];
      if (!l) return true;
      return (porDia[grupo] || 0) < l.rpd && recentes(grupo).length < l.rpm;
    },
    registrar(grupo) {
      if (!grupo) return;
      rolar();
      porDia[grupo] = (porDia[grupo] || 0) + 1;
      recentes(grupo).push(agora());
      sujo = true;
      salvar();
    },
    estado() {
      rolar();
      const l = limites();
      return Object.fromEntries(Object.entries(l).map(([g, lim]) => [g, { usados_hoje: porDia[g] || 0, limite_dia: lim.rpd, ultimo_minuto: recentes(g).length, limite_minuto: lim.rpm, restante_hoje: Math.max(0, lim.rpd - (porDia[g] || 0)) }]));
    },
  };
}

// ── tokens por minuto (TPM) ─────────────────────────────────────────────────────
// Medido em 2026-09-20 nos cabeçalhos do Groq: 1000 req/dia E 8000 tokens/min POR MODELO. Uma mensagem com ferramentas pesa ~2,5–4 mil
// tokens de prompt fixo (+ histórico + resposta): 2 mensagens no mesmo minuto já estouram o limite → 429 → cooldown → fallback lento.
// O roteador agora sabe quanto já gastou no último minuto e manda o pedido para outro provedor ANTES de bater no 429.
export function limitesTpm(env = process.env) {
  return { groq: int(env.GROQ_TPM, 8000), groq_large: int(env.GROQ_LARGE_TPM, 8000) };
}

export function criarTpm({ limites = limitesTpm, agora = Date.now, margem = 0.9 } = {}) {
  const janela = {}; // { nome: [{t, tokens}] }
  const usados = (nome) => { const t = agora(); return (janela[nome] = (janela[nome] || []).filter((x) => t - x.t < 60_000)).reduce((s, x) => s + x.tokens, 0); };
  return {
    usados,
    /** Saturado = já gastou algo neste minuto E este pedido passaria de ~90% do limite. Pedido gigante sozinho NÃO conta (não há como "esperar"). */
    saturado(nome, tokens) {
      const lim = limites()[nome];
      if (!lim) return false;
      const u = usados(nome);
      return u > 0 && u + tokens > lim * margem;
    },
    registrar(nome, tokens) { if (limites()[nome]) { usados(nome); janela[nome].push({ t: agora(), tokens: Math.max(0, Math.round(tokens)) }); } },
    estado() { const l = limites(); return Object.fromEntries(Object.keys(l).map((n) => [n, { usados_ultimo_minuto: usados(n), limite_minuto: l[n] }])); },
  };
}
export const tpm = criarTpm();

/** Tokens ≈ caracteres/3,6 (PT-BR/JSON) do prompt + ferramentas + uma resposta típica (o Groq só desconta ~7% do max_tokens: testado). */
export function estimarTokens({ messages = [], tools = [], maxTokens = 1024 } = {}) {
  const chars = JSON.stringify(messages).length + (tools.length ? JSON.stringify(tools).length : 0);
  return Math.round(chars / 3.6) + Math.min(Number(maxTokens) || 1024, 700);
}

/** Instância global do processo (persistida em data/llm_quota.json). */
export const cota = criarCota({ arquivo: join(DATA, 'llm_quota.json') });

// ── catálogo vivo / auditoria ────────────────────────────────────────────────────
const j = async (url, headers, fetchImpl) => {
  const r = await fetchImpl(url, { headers, signal: AbortSignal.timeout(25_000) });
  if (!r.ok) throw new Error(`${url} → ${r.status}`);
  return r.json();
};

/** Consulta as listas públicas e diz o que está vivo, o que morreu e o que é novo. Somente leitura. */
export async function atualizarCatalogo({ fetchImpl = fetch, env = process.env, salvarEm = join(DATA, 'llm_catalogo.json') } = {}) {
  const out = { verificado_em: new Date().toISOString(), openrouter: null, nvidia: null, tokenrouter: null, erros: [] };

  try {
    const or = (await j('https://openrouter.ai/api/v1/models', {}, fetchImpl)).data || [];
    const livres = or.filter((m) => Number(m.pricing?.prompt) === 0 && Number(m.pricing?.completion) === 0 && (m.architecture?.output_modalities || ['text']).includes('text'));
    const ids = new Set(livres.map((m) => m.id));
    out.openrouter = {
      total: or.length,
      gratuitos: livres.map((m) => ({ id: m.id, contexto: m.context_length, tools: (m.supported_parameters || []).includes('tools') })),
      configurados_mortos: Object.entries(OR_FREE).filter(([, v]) => !ids.has(v.model)).map(([nome, v]) => ({ provider: nome, model: v.model })),
      novos_nao_usados: livres.map((m) => m.id).filter((id) => !Object.values(OR_FREE).some((v) => v.model === id)).slice(0, 30),
    };
  } catch (e) { out.erros.push(`openrouter: ${e.message}`); }

  try {
    const nv = (await j(`${NVIDIA_BASE}/models`, {}, fetchImpl)).data || [];
    const ids = new Set(nv.map((m) => m.id));
    out.nvidia = { total: nv.length, configurados_mortos: Object.entries(NVIDIA).filter(([, v]) => !ids.has(v.model)).map(([nome, v]) => ({ provider: nome, model: v.model })), chave_configurada: !!env.NVIDIA_API_KEY };
  } catch (e) { out.erros.push(`nvidia: ${e.message}`); }

  try {
    const base = String(env.TOKENROUTER_BASE_URL || 'https://api.tokenrouter.com/v1').replace(/\/+$/, '').replace(/\/v1$/, '');
    const lista = (await j(`${base}/api/pricing`, {}, fetchImpl)).data || [];
    const preco = (m) => (m.quota_type === 1 ? m.model_price : m.model_ratio * 2); // convenção new-api: ratio × US$2 por milhão de tokens de entrada
    const gratis = lista.filter((m) => (m.quota_type === 1 ? m.model_price === 0 : m.model_ratio === 0)).map((m) => m.model_name);
    out.tokenrouter = {
      total: lista.length,
      gratis,
      configurados_mortos: Object.entries(TOKENROUTER).filter(([, v]) => !lista.some((m) => m.model_name === v.model)).map(([nome, v]) => ({ provider: nome, model: v.model })),
      mais_baratos_texto: lista.filter((m) => m.quota_type === 0 && /Text/i.test(m.tags || '') && m.model_ratio > 0).sort((a, b) => a.model_ratio - b.model_ratio).slice(0, 8).map((m) => ({ model: m.model_name, usd_por_milhao_entrada: +preco(m).toFixed(3), usd_por_milhao_saida: +(preco(m) * m.completion_ratio).toFixed(3) })),
      aviso: 'preços derivados da tabela pública (ratio×US$2/M, convenção do new-api): confirme no painel do TokenRouter antes de gastar',
    };
  } catch (e) { out.erros.push(`tokenrouter: ${e.message}`); }

  if (salvarEm) { try { mkdirSync(dirname(salvarEm), { recursive: true }); writeFileSync(salvarEm, JSON.stringify(out, null, 2)); } catch { /* opcional */ } }
  return out;
}

/** Resumo honesto do que dá para esperar (números de referência, não garantias). */
export function estimativaDeCapacidade(env = process.env) {
  const l = limitesPadrao(env);
  const tokPorChamada = 1500; // média conservadora: prompt + resposta
  const por = (rpd) => Math.round((rpd * tokPorChamada) / 1000) / 1000;
  return {
    premissa: `${tokPorChamada} tokens por chamada (média conservadora)`,
    openrouter_free: { chamadas_dia: l.openrouter_free.rpd, milhoes_tokens_dia: por(l.openrouter_free.rpd), nota: 'sobe para 1000/dia se você já comprou US$10 uma vez (defina OPENROUTER_FREE_RPD=1000)' },
    nvidia: { chamadas_dia: l.nvidia.rpd, milhoes_tokens_dia: por(l.nvidia.rpd), nota: 'fontes divergem (≈1000/dia ou só 40 RPM sem teto diário); use o que a sua conta mostrar' },
    tokenrouter_gptoss_pago: { usd_por_milhao_entrada: 0.039, usd_por_milhao_saida: 0.18, nota: 'US$1 compra dezenas de milhões de tokens de entrada; só com TOKENROUTER_ALLOW_PAID=1' },
    outros_ja_configurados: 'Groq, Gemini, Mistral (plano Experiment: ~1 bi tokens/mês, exige aceitar uso p/ treino) — cada provedor tem cota própria',
  };
}
