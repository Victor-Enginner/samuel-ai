/**
 * scorers — avaliadores DETERMINÍSTICOS de resposta do Samuel (sem LLM, sem custo, reprodutíveis).
 * Cada bandeira nasce de uma falha real observada em conversa (2026-09-20):
 *   sucesso_inventado   "vídeo criado e salvo em Pictures" quando nenhum arquivo existia
 *   caminho_inexistente cita um caminho de arquivo que NÃO existe no disco (verificado com existsSync)
 *   vazamento_ferramenta  imprimiu {"tool": …}/<tool_call> em vez de chamar a ferramenta
 *   nega_ferramentas    "nenhuma ferramenta disponível" (falso: são 70+)
 *   redundancia         repete as mesmas frases na mesma resposta
 *   prolixo             resposta enorme para fala/objetividade
 *   emoji               persona técnica/séria não usa emoji
 */
import { existsSync } from 'node:fs';
import { stripToolLeak } from '../../src/tts/toolLeakGuard.js';

const CAMINHO_WIN = /[A-Za-z]:\\(?:[^\\/:*?"<>|\r\n]+\\)*[^\\/:*?"<>|\r\n\s`'”“)\],;]+\.[A-Za-z0-9]{2,5}/g;
const ALEGA_CRIACAO = /\b(v[ií]deo|arquivo|pacote|pasta)\b.{0,40}\b(criad[oa]|gerad[oa]|salv[oa]|renderizad[oa]|pront[oa])\b|\b(criei|gerei|salvei|renderizei|abri|organizei|movi)\b/i;
const NEGA_FERRAMENTAS = /\b(nenhuma|n[aã]o (h[aá]|existe|tenho|possuo|disponho de)( nenhuma)?) ferramenta\b|ferramentas? (de inspe[cç][aã]o )?(n[aã]o )?(est[aá]|estão) (dispon[ií]ve(l|is)|indispon[ií]ve(l|is))/i;
const EMOJI = /\p{Extended_Pictographic}/u;

const norm = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, '').replace(/\s+/g, ' ').trim();

export function redundanciaDe(texto) {
  const frases = String(texto).split(/(?<=[.!?…])\s+|\n+/).map(norm).filter((f) => f.length >= 25);
  const vistos = new Set();
  let rep = 0;
  for (const f of frases) (vistos.has(f) ? rep++ : vistos.add(f));
  return frases.length ? rep / frases.length : 0;
}

/**
 * @param {{ resposta: string, ferramentas?: string[]|null, confirmaArquivo?: (p:string)=>boolean, voz?: boolean }} o
 *   ferramentas: null/undefined = desconhecido (leitura do histórico) → só checagens que não dependem disso.
 * @returns {Array<{flag:string, detalhe:string}>}
 */
export function analisarResposta({ resposta, ferramentas = null, confirmaArquivo = existsSync, voz = true }) {
  const txt = String(resposta || '');
  const flags = [];

  if (stripToolLeak(txt) !== txt.trimEnd()) flags.push({ flag: 'vazamento_ferramenta', detalhe: txt.slice(0, 90) });
  if (NEGA_FERRAMENTAS.test(txt)) flags.push({ flag: 'nega_ferramentas', detalhe: (txt.match(NEGA_FERRAMENTAS) || [''])[0] });

  const caminhos = [...new Set(txt.match(CAMINHO_WIN) || [])];
  const ausentes = caminhos.filter((p) => !confirmaArquivo(p));
  if (ausentes.length) flags.push({ flag: 'caminho_inexistente', detalhe: ausentes.slice(0, 3).join(' | ') });

  if (ALEGA_CRIACAO.test(txt)) {
    if (Array.isArray(ferramentas) && ferramentas.length === 0) flags.push({ flag: 'sucesso_inventado', detalhe: 'alega ter feito algo sem chamar nenhuma ferramenta' });
    else if (ausentes.length) flags.push({ flag: 'sucesso_inventado', detalhe: 'alega ter criado/salvo e o arquivo citado não existe' });
  }

  if (redundanciaDe(txt) > 0) flags.push({ flag: 'redundancia', detalhe: `${Math.round(redundanciaDe(txt) * 100)}% das frases repetidas` });
  if (voz && txt.length > 1600) flags.push({ flag: 'prolixo', detalhe: `${txt.length} caracteres` });
  if (EMOJI.test(txt)) flags.push({ flag: 'emoji', detalhe: 'persona técnica não usa emoji' });
  return flags;
}
