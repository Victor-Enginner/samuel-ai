/**
 * Tool: modelos_ia
 * Base CURADA E FONTEADA sobre modelos de IA (clássicos que ainda existem, fronteira, pesos abertos) e sobre AGI.
 * Regra de ouro: responde só com o que está na base; se não consta, diz que não consta (nunca inventa versão/data).
 * Cada item traz fontes, data de verificação e confiança — o modelo deve repassá-las.
 */
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const FILE = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'data', 'modelos_ia.json');
const STALE_DAYS = 90;

let _kb = null;
const kb = () => (_kb ||= JSON.parse(readFileSync(FILE, 'utf8')));

const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function idadeDias(iso, agora = Date.now()) {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? Math.floor((agora - t) / 86_400_000) : Infinity;
}

const view = (m) => ({
  nome: m.nome, organizacao: m.organizacao, ano: m.ano, categoria: m.categoria, aberto: m.aberto,
  existe_hoje: m.existe_hoje, resumo: m.resumo, fontes: m.fontes, verificado_em: m.verificado_em, confianca: m.confianca,
});

export function buscar(consulta, base = kb()) {
  const q = norm(consulta);
  const termos = q.split(/[^a-z0-9.+-]+/).filter((t) => t.length >= 2);
  if (!termos.length) return [];
  return base.modelos
    .map((m) => {
      const alvo = norm(`${m.id} ${m.nome} ${m.organizacao}`);
      const pts = termos.reduce((a, t) => a + (alvo.includes(t) ? 1 : 0), 0);
      return { m, pts };
    })
    .filter((x) => x.pts > 0)
    .sort((a, b) => b.pts - a.pts)
    .map((x) => x.m);
}

export default {
  name: 'modelos_ia',
  description:
    'Base verificada e fonteada sobre modelos de IA: clássicos que ainda existem (LSTM, word2vec, BERT, GPT-2, T5…), modelos de fronteira e de pesos abertos (Claude, GPT, Gemini, Llama, Qwen, DeepSeek…) e o estado do conceito de AGI. ' +
    'Use SEMPRE para perguntas sobre "melhores modelos", "mais antigos que ainda existem", versões, datas e AGI — em vez de responder de memória. ' +
    'Só responda com o que a ferramenta devolver e cite as fontes/confiança; se algo não constar, diga que não consta na base (não invente).',
  parameters: {
    type: 'object',
    properties: {
      acao: { type: 'string', enum: ['buscar', 'listar', 'agi'], description: 'buscar = por nome/organização; listar = por categoria; agi = estado do conceito de AGI' },
      consulta: { type: 'string', description: 'Nome ou organização (ex.: "bert", "meta", "deepseek")' },
      categoria: { type: 'string', enum: ['classico', 'fronteira', 'open-weights'], description: 'Filtro para acao=listar' },
    },
    required: ['acao'],
  },

  async execute({ acao = 'listar', consulta, categoria } = {}) {
    const base = kb();
    const idade = idadeDias(base.base_verificada_em);
    const cabecalho = {
      base_verificada_em: base.base_verificada_em,
      ...(idade > STALE_DAYS ? { aviso_defasagem: `A base tem ${idade} dias; modelos de fronteira mudam em semanas — confirme na web antes de afirmar “o melhor atual”.` } : {}),
      aviso: base.aviso_geral,
    };

    if (acao === 'agi') return { sucesso: true, ...cabecalho, agi: base.agi };

    if (acao === 'buscar') {
      const achados = buscar(consulta, base);
      if (!achados.length) {
        return { sucesso: true, encontrado: false, ...cabecalho, mensagem: `“${consulta}” não consta na base verificada. Não vou inferir versão, data ou desempenho; posso pesquisar na web se você quiser.` };
      }
      return { sucesso: true, encontrado: true, ...cabecalho, resultados: achados.slice(0, 5).map(view) };
    }

    const lista = base.modelos.filter((m) => !categoria || m.categoria === categoria).sort((a, b) => a.ano - b.ano);
    return { sucesso: true, ...cabecalho, total: lista.length, resultados: lista.map(view) };
  },
};
