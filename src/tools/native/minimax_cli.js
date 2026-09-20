/**
 * Tool: minimax_cli
 * Usa o CLI oficial da MiniMax (`mmx`) para texto, imagem, voz, vídeo, visão e busca — SEM shell (execFile com argv),
 * então o texto do usuário nunca vira comando. Requer o mmx instalado e o login feito pelo usuário (mmx auth login):
 * este código nunca lê, pede nem grava chaves. É um serviço PAGO (Token Plan da MiniMax).
 */
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { join, dirname, resolve, sep, extname } from 'node:path';
import { homedir } from 'node:os';

const run = (cmd, args, timeout) =>
  new Promise((res) => execFile(cmd, args, { windowsHide: true, timeout, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => res({ ok: !err, code: err?.code ?? 0, out: String(stdout || ''), err: String(stderr || '') })));

/** Acha o script JS do mmx para rodar com `node` direto (sem passar pelo mmx.cmd/shell). */
export async function resolverMmx() {
  const w = await run('where', ['mmx'], 8000);
  if (!w.ok) return null;
  for (const linha of w.out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)) {
    const pkg = join(dirname(linha), 'node_modules', 'mmx-cli', 'package.json');
    if (!existsSync(pkg)) continue;
    try {
      const j = JSON.parse(readFileSync(pkg, 'utf8'));
      const bin = typeof j.bin === 'string' ? j.bin : j.bin?.mmx || Object.values(j.bin || {})[0];
      const js = bin && join(dirname(pkg), bin);
      if (js && existsSync(js)) return { node: process.execPath, script: js, versao: j.version };
    } catch { /* tenta o próximo */ }
  }
  return null;
}

const dentroDoHome = (p, home = homedir()) => { const r = resolve(p), h = resolve(home); return r.startsWith(h + sep); };
const saidaPadrao = (ext, home = homedir()) => join(home, 'Pictures', 'Samuel', 'minimax', `mmx_${new Date().toISOString().replace(/[:.]/g, '-')}${ext}`);
const semTraco = (v) => (typeof v === 'string' && v.trim().startsWith('-') ? (() => { throw new Error('o texto não pode começar com "-"'); })() : String(v ?? '').trim());

/** Monta o argv a partir dos parâmetros estruturados (flags conferidas no código-fonte do mmx-cli). */
export function montarArgs({ comando, texto, sistema, arquivo, saida, voz, duracao, proporcao }, home = homedir()) {
  const out = saida ? resolve(saida) : null;
  if (out && !dentroDoHome(out, home)) throw new Error('a saída deve ficar dentro da sua pasta de usuário');
  const t = texto != null ? semTraco(texto) : '';
  switch (comando) {
    case 'texto':
      if (!t) throw new Error('informe texto');
      return { args: ['text', 'chat', '--message', t, ...(sistema ? ['--system', semTraco(sistema)] : []), '--output', 'json'], timeout: 120_000 };
    case 'busca':
      if (!t) throw new Error('informe texto (a consulta)');
      return { args: ['search', 'query', '--q', t, '--output', 'json'], timeout: 60_000 };
    case 'imagem': {
      if (!t) throw new Error('informe texto (descrição da imagem)');
      const f = out || saidaPadrao('.jpg', home);
      return { args: ['image', 'generate', '--prompt', t, '--out', f], saida: f, timeout: 180_000 };
    }
    case 'fala': {
      if (!t) throw new Error('informe texto (o que falar)');
      const f = out || saidaPadrao('.mp3', home);
      return { args: ['speech', 'synthesize', '--text', t, '--out', f, ...(voz ? ['--voice', semTraco(voz)] : [])], saida: f, timeout: 180_000 };
    }
    case 'video': {
      if (!t) throw new Error('informe texto (descrição do vídeo)');
      const f = out || saidaPadrao('.mp4', home);
      const d = duracao ? Math.min(15, Math.max(4, Math.round(Number(duracao)))) : null;
      return { args: ['video', 'generate', '--prompt', t, '--download', f, ...(d ? ['--duration', String(d)] : []), ...(proporcao ? ['--ratio', semTraco(proporcao)] : [])], saida: f, timeout: 12 * 60_000 };
    }
    case 'visao': {
      if (!arquivo) throw new Error('informe arquivo (imagem local ou URL)');
      const a = /^https?:\/\//i.test(arquivo) ? arquivo : resolve(arquivo);
      if (!/^https?:\/\//i.test(a) && !existsSync(a)) throw new Error(`arquivo não existe: ${a}`);
      return { args: ['vision', 'describe', '--image', a, ...(t ? ['--prompt', t] : [])], timeout: 120_000 };
    }
    case 'quota':
      return { args: ['quota', 'show', '--output', 'json'], timeout: 30_000 };
    default:
      throw new Error(`comando desconhecido: ${comando}`);
  }
}

export default {
  name: 'minimax_cli',
  description:
    'Usa o CLI oficial da MiniMax (mmx) para gerar/consultar: texto, busca web, imagem, fala (TTS), vídeo, descrição de imagem e saldo (quota). É PAGO (exige o plano Token Plan da MiniMax) e exige que o usuário já tenha feito `mmx auth login` — nunca peça nem digite chaves. ' +
    'action=status verifica instalação/login; action=executar roda o comando. Arquivos gerados ficam em ~/Pictures/Samuel/minimax e são verificados no disco. Se o mmx não estiver instalado, ofereça: apps_externas action=instalar id=minimax-cli.',
  parameters: {
    type: 'object',
    properties: {
      action: { type: 'string', enum: ['status', 'executar'], description: 'status = instalação e saldo; executar = roda um comando' },
      comando: { type: 'string', enum: ['texto', 'busca', 'imagem', 'fala', 'video', 'visao', 'quota'], description: 'Para executar' },
      texto: { type: 'string', description: 'Prompt / mensagem / consulta / texto a falar' },
      sistema: { type: 'string', description: 'texto: system prompt opcional' },
      arquivo: { type: 'string', description: 'visao: imagem local ou URL' },
      saida: { type: 'string', description: 'imagem/fala/video: caminho do arquivo de saída (dentro do HOME; opcional)' },
      voz: { type: 'string', description: 'fala: id da voz (opcional)' },
      duracao: { type: 'number', description: 'video: segundos (4–15)' },
      proporcao: { type: 'string', description: 'video: ex. 9:16, 16:9' },
    },
    required: ['action'],
  },
  timeoutMs: (a) => (a?.comando === 'video' ? 13 * 60_000 : 200_000),

  async execute(params = {}) {
    try {
      const mmx = await resolverMmx();
      if (!mmx) return { sucesso: false, instalado: false, aviso: 'O mmx não está instalado (ou não achei o pacote npm mmx-cli). Instale com apps_externas action=instalar id=minimax-cli (pede sua aprovação) e faça `mmx auth login` você mesmo.' };

      if (params.action === 'status') {
        const q = await run(mmx.node, [mmx.script, 'quota', 'show', '--output', 'json'], 30_000);
        return { sucesso: true, instalado: true, versao: mmx.versao, logado: q.ok, quota: q.ok ? q.out.slice(0, 800) : undefined, aviso: q.ok ? undefined : 'instalado, mas o comando de saldo falhou — provavelmente falta `mmx auth login` (faça você mesmo; não vou digitar chaves).' };
      }

      const plano = montarArgs(params);
      const r = await run(mmx.node, [mmx.script, ...plano.args], plano.timeout);
      const res = { sucesso: r.ok, comando: params.comando, saida_texto: r.out.slice(0, 4000), erro: r.ok ? undefined : (r.err || r.out).slice(0, 800) };
      if (plano.saida) {
        const existe = existsSync(plano.saida) && statSync(plano.saida).size > 0;
        res.arquivo = { caminho: plano.saida, existe, tamanho_kb: existe ? Math.round(statSync(plano.saida).size / 1024) : 0, extensao: extname(plano.saida) };
        res.sucesso = r.ok && existe;
        res.verificado = existe;
      }
      return res;
    } catch (e) {
      return { sucesso: false, error: e.message };
    }
  },
};
