/**
 * Tool: canal_dark_rotina_diaria
 * Rotina de conteúdo diária do canal dark — chamável de duas formas:
 *   1. Direto: "executa a rotina do canal dark"
 *   2. Agendada: o usuário cria um lembrete com ação de tool (ver lembrete_criar)
 *
 * O que faz:
 *   - Escolhe o nicho (parâmetro, memória de trabalho ou rotação automática)
 *   - Gera a ideia do dia (sem repetir temas já usados — lê o histórico em
 *     ~/Videos/Samuel/canal-dark/)
 *   - Cria o pacote de produção completo (roteiro, cenas, narração, legendas...)
 *   - Registra tudo no log para acompanhamento
 *
 * 100% local, sem chave de IA. Opcionalmente dispara geração no Lumen se ele
 * estiver com AI provider ativo.
 */

import { readdirSync, existsSync } from 'fs';
import { join, resolve } from 'path';
import os from 'os';
import { executeTool } from '../executor.js';
import { loadTools } from '../loader.js';

// Cache da lista de tools — executeTool exige a lista explícita
let _toolsCache = null;
async function runTool(name, args) {
  if (!_toolsCache) _toolsCache = await loadTools();
  return executeTool(name, args, _toolsCache);
}

const BASE_DIR = join(os.homedir(), 'Videos', 'Samuel', 'canal-dark');

// Rotação de ângulos para variar o conteúdo ao longo da semana
const ANGULOS = [
  'o lado escondido', 'o que ninguem te conta', 'a historia esquecida',
  'o erro que todo mundo comete', '3 fatos que parecem mentira',
  'a verdade por tras', 'o detalhe que muda tudo', 'antes de acreditar, veja isso',
];

function temasJaUsados() {
  if (!existsSync(BASE_DIR)) return new Set();
  // Pastas têm formato YYYY-MM-DD_slug-do-tema → extrai o slug
  return new Set(readdirSync(BASE_DIR, { withFileTypes: true })
    .filter(d => d.isDirectory() && /^\d{4}-\d{2}-\d{2}_/.test(d.name))
    .map(d => d.name.replace(/^\d{4}-\d{2}-\d{2}_/, '').toLowerCase()));
}

export default {
  name: 'canal_dark_rotina_diaria',
  description: 'Executa a rotina diária de conteúdo do canal dark: escolhe o tema do dia sem repetir os anteriores, gera o pacote de produção completo em ~/Videos/Samuel/canal-dark e registra no log. Use \"agende a rotina do canal dark todo dia às 9h\" para automatizar.',
  parameters: {
    type: 'object',
    properties: {
      nicho: {
        type: 'string',
        description: 'Nicho do canal. Se não informar, usa o último nicho gravado ou \"curiosidades misteriosas\".',
      },
      duracao_segundos: {
        type: 'number',
        description: 'Duração alvo do vídeo (30-600s). Padrão 60.',
      },
      plataforma: {
        type: 'string',
        description: 'shorts, youtube, reels ou tiktok. Padrão shorts.',
      },
      abrir_pasta: {
        type: 'boolean',
        description: 'Abre a pasta do pacote no Explorer ao final. Padrão false (importante para execução agendada).',
      },
    },
  },

  async execute({ nicho, duracao_segundos = 60, plataforma = 'shorts', abrir_pasta = false } = {}) {
    const inicio = Date.now();

    // ── Nicho: parâmetro → memória de trabalho → padrão ──────────
    let nichoFinal = (nicho || '').trim();
    if (!nichoFinal) {
      try {
        const { getWorkingMemorySnapshot } = await import('../../system/workingMemory.js');
        const snap = getWorkingMemorySnapshot();
        const m = String(snap || '').match(/nicho[^a-z]*([a-zà-ú\s]{4,40})/i);
        if (m) nichoFinal = m[1].trim();
      } catch { /* memória indisponível */ }
    }
    nichoFinal = nichoFinal || 'curiosidades misteriosas';

    // ── Ideia do dia: gera 8 e pega a primeira que não repete ────
    const usados = temasJaUsados();
    const ideiasRes = await runTool('canal_dark_gerar_ideias', { nicho: nichoFinal, quantidade: 8, plataforma });
    if (ideiasRes?.error) return { error: `Falha ao gerar ideias: ${ideiasRes.error}` };

    const slug = t => String(t).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 70);
    const ideiaNova = ideiasRes.ideias.find(i => !usados.has(slug(i.titulo))) || ideiasRes.ideias[0];
    const anguloDoDia = ANGULOS[new Date().getDate() % ANGULOS.length];

    // ── Pacote completo ──────────────────────────────────────────
    const pacoteRes = await runTool('canal_dark_criar_pacote_video', {
      tema: ideiaNova.titulo,
      nicho: nichoFinal,
      duracao_segundos,
      plataforma,
      tom: 'curioso e intenso',
      abrir_pasta,
    });
    if (pacoteRes?.error) return { error: `Falha ao criar pacote: ${pacoteRes.error}` };

    const durouMs = Date.now() - inicio;
    const message = `Rotina do canal dark concluída em ${Math.round(durouMs / 100) / 10}s. Tema de hoje (${anguloDoDia}): "${ideiaNova.titulo}". Pacote completo em ${pacoteRes.folder}. Revise e edite no CapCut quando quiser.`;

    return {
      success: true,
      nicho: nichoFinal,
      tema: ideiaNova.titulo,
      angulo: anguloDoDia,
      evitouRepetidos: usados.size,
      folder: pacoteRes.folder,
      duracaoMs: durouMs,
      message,
    };
  },
};
