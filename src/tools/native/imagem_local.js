/**
 * Tool: imagem_local
 * Gera imagens com IA 100% no PC (sem nuvem, sem chave, sem custo): stable-diffusion.cpp (MIT, backend Vulkan → funciona na RX 580)
 * + Z-Image-Turbo (Apache-2.0) + Qwen3-4B (Apache-2.0) + VAE FLUX (Apache-2.0). Pesos em SAMUEL_MODELS_DIR (D:), saída em SAMUEL_MEDIA_DIR.
 * Diz a verdade sobre o estado: se os modelos ainda estão baixando, informa o progresso em vez de fingir.
 */
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { dirModelos, dirMidia, dentroDePermitida } from '../../system/storage.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const SD_CLI = join(ROOT, 'external', 'sd-cpp', 'bin', 'sd-cli.exe');

export const ARQUIVOS = {
  difusao: 'z_image_turbo-Q3_K.gguf',
  llm: 'Qwen3-4B-Instruct-2507-Q4_K_M.gguf',
  vae: 'ae.safetensors',
};

const slug = (s) => String(s || 'imagem').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'imagem';
const multiplo64 = (v, d) => Math.min(768, Math.max(256, Math.round((Number(v) || d) / 64) * 64));

/** Largura/altura de um PNG lidas do cabeçalho IHDR (verificação do arquivo gerado). */
export function dimensoesPng(arquivo) {
  const b = readFileSync(arquivo);
  if (b.length < 24 || b.toString('ascii', 1, 4) !== 'PNG') return null;
  return { largura: b.readUInt32BE(16), altura: b.readUInt32BE(20) };
}

const CHUNK = 8 * 1024 * 1024; // mesmo tamanho de pedaço do downloader paralelo

/**
 * O downloader RESERVA o tamanho total do arquivo no início, então "existe com o tamanho certo" NÃO prova que terminou.
 * Prova = o arquivo de pedaços (.partes.json) lista TODOS os pedaços. Sem esse arquivo (você colocou o modelo à mão) vale o tamanho.
 */
export function baixadoPorCompleto(caminho) {
  if (!existsSync(caminho)) return { completo: false, mb: 0, feito_mb: 0 };
  const total = statSync(caminho).size;
  const side = caminho + '.partes.json';
  if (!existsSync(side)) return { completo: total > 0, mb: Math.round(total / 1048576), feito_mb: Math.round(total / 1048576) };
  let feitos = 0;
  try { feitos = JSON.parse(readFileSync(side, 'utf8')).length; } catch { /* sidecar sendo gravado */ }
  const n = Math.ceil(total / CHUNK);
  return { completo: n > 0 && feitos >= n, mb: Math.round(total / 1048576), feito_mb: Math.min(Math.round(total / 1048576), Math.round((feitos * CHUNK) / 1048576)) };
}

export function estadoModelos({ env = process.env } = {}) {
  const pasta = join(dirModelos({ env }), 'z-image');
  const f = Object.fromEntries(Object.entries(ARQUIVOS).map(([k, nome]) => { const p = join(pasta, nome); const b = baixadoPorCompleto(p); return [k, { arquivo: nome, existe: existsSync(p), completo: b.completo, mb: b.mb, baixado_mb: b.feito_mb }]; }));
  return { pasta, motor_instalado: existsSync(SD_CLI), arquivos: f, pronto: existsSync(SD_CLI) && Object.values(f).every((x) => x.completo) };
}

/** Monta o argv (sem shell). Flags do exemplo oficial do Z-Image-Turbo em stable-diffusion.cpp/docs/z_image.md. */
export function montarArgs({ prompt, largura, altura, passos, semente, saida, pasta }) {
  const p = String(prompt || '').trim();
  if (p.length < 3 || p.length > 1500) throw new Error('descreva a imagem em 3 a 1500 caracteres');
  if (p.startsWith('-')) throw new Error('o texto não pode começar com "-"');
  const args = [
    '--diffusion-model', join(pasta, ARQUIVOS.difusao), '--vae', join(pasta, ARQUIVOS.vae), '--llm', join(pasta, ARQUIVOS.llm),
    '--cfg-scale', '1.0', '--offload-to-cpu', '--diffusion-fa', '--steps', String(Math.min(20, Math.max(2, Math.round(Number(passos) || 8)))),
    '-W', String(multiplo64(largura, 512)), '-H', String(multiplo64(altura, 512)), '-p', p, '-o', saida,
  ];
  if (Number.isFinite(Number(semente))) args.push('--seed', String(Math.round(Number(semente))));
  return args;
}

/** Gera uma imagem localmente. Nunca lança: devolve { sucesso, ... } com o motivo real quando não dá. */
export async function gerarImagemLocal({ prompt, largura, altura, passos, semente } = {}) {
  try {
    const st = estadoModelos();
    if (!st.motor_instalado) return { sucesso: false, error: `motor não instalado (${SD_CLI}). Veja external/README.md.` };
    if (!st.pronto) return { sucesso: false, pronto: false, arquivos: st.arquivos, aviso: 'os modelos ainda estão baixando (ou faltam arquivos); não vou fingir que gerei nada' };

    const dir = join(dirMidia(), 'imagens');
    if (!dentroDePermitida(dir)) return { sucesso: false, error: 'pasta de saída fora das áreas permitidas' };
    mkdirSync(dir, { recursive: true });
    const saida = join(dir, `${new Date().toISOString().slice(0, 10)}_${slug(prompt)}_${randomUUID().slice(0, 6)}.png`);
    const args = montarArgs({ prompt, largura, altura, passos, semente, saida, pasta: st.pasta });

    const t0 = Date.now();
    const r = await new Promise((res) => execFile(SD_CLI, args, { windowsHide: true, timeout: 24 * 60_000, maxBuffer: 32 * 1024 * 1024, cwd: dirname(SD_CLI) }, (err, stdout, stderr) => res({ err, out: String(stdout || '') + String(stderr || '') })));
    const seg = Math.round((Date.now() - t0) / 1000);
    if (r.err || !existsSync(saida)) return { sucesso: false, verificado: false, segundos: seg, error: (r.err?.message || 'o motor terminou sem gravar a imagem').slice(0, 200), ultimas_linhas: r.out.split(/\r?\n/).slice(-6).join('\n').slice(-500) };
    const dim = dimensoesPng(saida);
    if (!dim) return { sucesso: false, verificado: false, error: 'o arquivo gravado não é um PNG válido', arquivo: saida };
    return { sucesso: true, verificado: true, arquivo: saida, ...dim, tamanho_kb: Math.round(statSync(saida).size / 1024), segundos: seg, motor: 'stable-diffusion.cpp (Vulkan)', modelo: 'Z-Image-Turbo Q3_K (Apache-2.0)' };
  } catch (e) {
    return { sucesso: false, error: e.message };
  }
}

/** Resumo legível de POR QUE o motor local não está pronto (para mensagens de erro honestas). */
export function motivoLocalIndisponivel() {
  const st = estadoModelos();
  if (!st.motor_instalado) return 'motor local (stable-diffusion.cpp) não instalado';
  const falta = Object.values(st.arquivos).filter((a) => !a.completo);
  if (!falta.length) return null;
  const ok = Object.values(st.arquivos).reduce((s, a) => s + (a.completo ? a.mb : a.baixado_mb), 0);
  return `modelos locais ainda baixando (${falta.map((a) => a.arquivo).join(', ')} incompleto)`;
}

export default {
  name: 'imagem_local',
  description:
    'Gera uma IMAGEM por IA totalmente no PC do usuário (grátis, offline, sem chave), com Z-Image-Turbo + stable-diffusion.cpp (Vulkan/RX 580). ' +
    'action=status (motor e modelos prontos? progresso do download), gerar (prompt, largura/altura até 768, passos). É LENTO em GPU antiga: avise o usuário que pode levar minutos. ' +
    'Salva em SAMUEL_MEDIA_DIR/imagens e VERIFICA o arquivo. Cite só o caminho devolvido. Descreva em inglês costuma render melhor.',
  parameters: {
    type: 'object',
    properties: {
      action: { type: 'string', enum: ['status', 'gerar'], description: 'status ou gerar' },
      prompt: { type: 'string', description: 'Descrição da imagem' },
      largura: { type: 'number', description: '256–768, múltiplo de 64 (padrão 512)' },
      altura: { type: 'number', description: '256–768, múltiplo de 64 (padrão 512)' },
      passos: { type: 'number', description: '2–20 (padrão 8, o ideal do Turbo)' },
      semente: { type: 'number', description: 'Semente para repetir um resultado (opcional)' },
    },
    required: ['action'],
  },
  timeoutMs: () => 25 * 60_000,

  async execute({ action = 'status', prompt, largura, altura, passos, semente } = {}) {
    try {
      const st = estadoModelos();
      if (action === 'status') return { sucesso: true, ...st, saida: join(dirMidia(), 'imagens') };
      return await gerarImagemLocal({ prompt, largura, altura, passos, semente });
    } catch (e) {
      return { sucesso: false, error: e.message };
    }
  },
};
