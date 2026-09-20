/**
 * Tool: youtube_primeiro_video
 * Orquestra o PRIMEIRO vídeo do canal dark de ponta a ponta em 1 comando:
 *   1. Checa o Lumen (AgentTube) — liga se estiver com chave de IA
 *   2. Gera ideias de nicho (canal_dark_gerar_ideias)
 *   3. Cria o pacote de produção completo (canal_dark_criar_pacote_video)
 *   4. Se o Lumen estiver com AI provider ativo: dispara a geração automática
 *   5. Agenda lembrete para revisão do material
 *
 * Caminho SEM chave (100% local): passos 2-3-5 — pacote pronto para edição no CapCut.
 * Caminho COM chave (Gemini etc): tudo acima + geração automática pelo Lumen.
 */

import { readFile } from 'fs/promises';
import { existsSync } from 'fs';
import { join, resolve } from 'path';
import fetch from 'node-fetch';
import { executeTool } from '../executor.js';
import { loadTools } from '../loader.js';

// Cache da lista de tools — executeTool exige a lista explícita
let _toolsCache = null;
async function runTool(name, args) {
  if (!_toolsCache) _toolsCache = await loadTools();
  return executeTool(name, args, _toolsCache);
}

// Resolve a raiz do Lumen (irmão de samuel-ai/ ou via env)
function lumenRoot() {
  const candidates = [
    process.env.YOUTUBE_AGENT_PATH,
    resolve(process.cwd(), '..', 'youtube-automation-agent'),
    'external/youtube-automation-agent',
  ].filter(Boolean);
  for (const c of candidates) {
    if (existsSync(join(process.cwd(), c, 'package.json'))) return join(process.cwd(), c);
    if (existsSync(c) && existsSync(join(c, 'package.json'))) return c;
  }
  return null;
}

// Lê a AI key do .env do Lumen sem fazer parse frágil — procura chave ativa
async function lumenAIKey(lumenPath) {
  try {
    const env = await readFile(join(lumenPath, '.env'), 'utf8');
    for (const line of env.split('\n')) {
      const m = line.match(/^(GEMINI_API_KEY|OPENROUTER_API_KEY|OPENAI_API_KEY|GLM_API_KEY|MOONSHOT_API_KEY|MIMO_API_KEY)=(.+)\s*$/);
      if (m && m[2].trim() && !/cole_aqui|your-|placeholder/i.test(m[2])) return true;
    }
  } catch { /* sem .env */ }
  return false;
}

export default {
  name: 'youtube_primeiro_video',
  description: 'Cria o PRIMEIRO vídeo do canal dark de ponta a ponta: gera ideias, monta o pacote de produção (roteiro, cenas, narração, legendas, prompts de imagem, títulos) em ~/Videos/Samuel/canal-dark e orienta os próximos passos. Opcionalmente dispara o Lumen (AgentTube) para geração automática se o AI provider estiver configurado.',
  parameters: {
    type: 'object',
    properties: {
      nicho: {
        type: 'string',
        description: 'Nicho do canal. Ex: misterio, curiosidades historicas, tecnologia, financas.',
      },
      tema: {
        type: 'string',
        description: 'Tema específico do 1º vídeo. Se não informar, o Samuel escolhe a melhor ideia do nicho.',
      },
      duracao_segundos: {
        type: 'number',
        description: 'Duração alvo (30-600s). Padrão 60 (shorts).',
      },
      plataforma: {
        type: 'string',
        description: 'shorts, youtube, reels ou tiktok. Padrão shorts.',
      },
      usar_lumen: {
        type: 'boolean',
        description: 'Tenta usar o Lumen para geração automática (precisa de AI provider configurado). Padrão: true.',
      },
    },
    required: ['nicho'],
  },

  async execute({ nicho, tema, duracao_segundos = 60, plataforma = 'shorts', usar_lumen = true }) {
    const passos = [];
    const lumenPath = usar_lumen ? lumenRoot() : null;
    let lumenPronto = false;
    let lumenMsg = 'Lumen não será usado (usar_lumen=false).';

    // ── Passo 1: checar Lumen ─────────────────────────────────────
    if (lumenPath) {
      try {
        const r = await fetch(process.env.YOUTUBE_AGENT_URL || 'http://localhost:3456/health', { timeout: 4000 });
        if (r.ok) {
          const h = await r.json();
          const temKey = await lumenAIKey(lumenPath);
          if (h.setupRequired) {
            lumenMsg = temKey
              ? 'Lumen rodando mas sem YouTube OAuth — modo híbrido: pacote local + upload manual.'
              : 'Lumen rodando SEM AI provider — coloque GEMINI_API_KEY no .env dele para geração automática.';
          } else {
            lumenPronto = true;
            lumenMsg = 'Lumen pronto para produção completa!';
          }
        }
      } catch {
        lumenMsg = 'Lumen não está rodando (npm start em youtube-automation-agent/). Seguindo com pacote local.';
      }
    }
    passos.push({ passo: 'Lumen', resultado: lumenMsg });

    // ── Passo 2: ideias do nicho ─────────────────────────────────
    const ideiasRes = await runTool('canal_dark_gerar_ideias', { nicho, quantidade: 8, plataforma });
    if (ideiasRes?.error) return { error: `Falha ao gerar ideias: ${ideiasRes.error}` };
    passos.push({ passo: 'Ideias', resultado: `${ideiasRes.total} ideias geradas para "${nicho}"` });

    // ── Passo 3: tema escolhido (o dado ou o #1) ─────────────────
    const temaFinal = (tema || '').trim() || ideiasRes.ideias[0].titulo;
    passos.push({ passo: 'Tema', resultado: `"${temaFinal}"` });

    // ── Passo 4: pacote de produção completo ─────────────────────
    const pacoteRes = await runTool('canal_dark_criar_pacote_video', {
      tema: temaFinal,
      nicho,
      duracao_segundos,
      plataforma,
      tom: 'curioso e intenso',
      abrir_pasta: true,
    });
    if (pacoteRes?.error) return { error: `Falha ao criar pacote: ${pacoteRes.error}` };
    passos.push({
      passo: 'Pacote',
      resultado: `${pacoteRes.arquivos.length} arquivos em ${pacoteRes.folder}`,
      folder: pacoteRes.folder,
    });

    // ── Passo 5: geração automática via Lumen (só se pronto) ─────
    let lumenJob = null;
    if (lumenPronto) {
      try {
        const base = process.env.YOUTUBE_AGENT_URL || 'http://localhost:3456';
        const r = await fetch(`${base}/api/jobs`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ topic: temaFinal, style: 'list', length: duracao_segundos <= 90 ? 'short' : 'medium' }),
          timeout: 10000,
        });
        if (r.ok) {
          lumenJob = await r.json();
          passos.push({ passo: 'Geração Lumen', resultado: `Job ${lumenJob.id || lumenJob.jobId || 'criado'} em andamento` });
        }
      } catch { passos.push({ passo: 'Geração Lumen', resultado: 'Falhou — edite o pacote local no CapCut' }); }
    }

    // ── Passo 6: lembrete para revisar ───────────────────────────
    let lembreteMsg = '';
    try {
      const lem = await runTool('lembrete_criar', {
        mensagem: `Revisar o vídeo "${temaFinal}" (pacote em ${pacoteRes.folder})`,
        quando: 'em 2 horas',
        tipo: 'notify',
      });
      lembreteMsg = lem?.message || '';
      if (lembreteMsg) passos.push({ passo: 'Lembrete', resultado: lembreteMsg });
    } catch { /* lembrete é opcional */ }

    // ── Mensagem final falável ───────────────────────────────────
    const proximo = lumenPronto
      ? 'O Lumen está gerando o vídeo automático. Acompanhe pelo dashboard na porta 3456.'
      : 'O pacote já está pronto para edição. Abra o CapCut e siga o checklist_capcut.md. Para produção 100% automática, configure a chave do Gemini no .env do Lumen.';

    const message = `Primeiro vídeo encaminhado! Escolhi "${temaFinal}". Criei o pacote completo em ${pacoteRes.folder} com roteiro, narração, legendas e prompts de imagem. ${proximo}`;

    return {
      success: true,
      tema: temaFinal,
      ideias: ideiasRes.ideias,
      folder: pacoteRes.folder,
      lumen: { pronto: lumenPronto, mensagem: lumenMsg, job: lumenJob },
      passos,
      message,
    };
  },
};
