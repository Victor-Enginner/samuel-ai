/**
 * Tool: abrir_programa
 * Descobre e abre QUALQUER programa instalado (IDEs, editores, CapCut, navegadores…) e confirma se abriu.
 * Só abre o que está no índice de instalados (Menu Iniciar / Loja / App Paths) — nunca um caminho ou comando arbitrário.
 */
import { existsSync } from 'node:fs';
import { resolve as resolvePath, dirname } from 'node:path';
import { spawn } from 'node:child_process';
import { listInstalledApps, resolveApp, launchEntry, norm } from '../../system/appFinder.js';
import { jailResolve } from './file_io.js';

const view = (e) => ({ nome: e.name, executavel: e.exe || null, atalho: e.lnk || null, app_id: e.appId || null, origem: e.source });

export default {
  name: 'abrir_programa',
  description:
    'Localiza e abre programas instalados no PC (IDEs como VS Code/Cursor/Kiro/PyCharm, CapCut, OBS, navegadores, Bloco de Notas, etc.) e CONFIRMA se abriu. ' +
    'Use para "abre o X", "inicia o X" e "onde está o X instalado" (action=localizar devolve o caminho real). Aceita nomes falados/mal transcritos (ex.: "ketchup" = CapCut). ' +
    'Opcionalmente abre um ARQUIVO no programa (arquivo=caminho). Só abre programas realmente instalados; se houver dúvida, devolve as opções em vez de adivinhar.',
  parameters: {
    type: 'object',
    properties: {
      action: { type: 'string', enum: ['abrir', 'localizar', 'listar'], description: 'abrir = abre e confirma; localizar = diz onde está instalado (não abre); listar = programas instalados' },
      nome: { type: 'string', description: 'Nome do programa como o usuário falou (ex.: "capcut", "vs code", "bloco de notas")' },
      arquivo: { type: 'string', description: 'Opcional: arquivo para abrir no programa (deve existir; ex.: um .mp4 no CapCut)' },
      filtro: { type: 'string', description: 'Para action=listar: filtra pelo nome' },
    },
    required: ['action'],
  },

  async execute({ action = 'abrir', nome, arquivo, filtro } = {}) {
    let index;
    try {
      index = await listInstalledApps();
    } catch (e) {
      return { error: e.message };
    }

    if (action === 'listar') {
      const f = norm(filtro || '');
      const lista = index.filter((e) => !f || norm(e.name).includes(f)).map((e) => e.name).sort((a, b) => a.localeCompare(b, 'pt-BR'));
      return { sucesso: true, total: lista.length, programas: lista.slice(0, 120) };
    }

    if (!nome || !String(nome).trim()) return { error: 'Informe o nome do programa.' };
    let r = resolveApp(nome, index);
    if (!r.best || r.score < 0.8) {
      // o índice fica em cache por 10 min: um programa recém-instalado só aparece depois de reescanear
      try { r = resolveApp(nome, await listInstalledApps({ force: true })); } catch { /* mantém o resultado anterior */ }
    }
    if (!r.best || r.score < 0.8) {
      return {
        sucesso: false,
        encontrado: false,
        mensagem: `Não encontrei "${nome}" entre os programas instalados. Não vou adivinhar.`,
        parecidos: r.candidates,
      };
    }
    if (r.ambiguous) {
      return { sucesso: false, encontrado: true, ambiguo: true, mensagem: `Mais de um programa combina com "${nome}". Diga qual.`, opcoes: r.candidates };
    }

    if (action === 'localizar') {
      return { sucesso: true, encontrado: true, ...view(r.best), confianca: r.score, outras_opcoes: r.candidates.slice(1) };
    }

    // ── abrir ──
    let fileArg;
    if (arquivo) {
      const j = jailResolve(arquivo);
      if (!j.ok) return { error: `Arquivo fora da área permitida: ${j.error}` };
      fileArg = resolvePath(j.path);
      if (!existsSync(fileArg)) return { error: `O arquivo não existe: ${fileArg}` };
    }
    const res = await launchEntry(r.best, { file: fileArg });

    // Destaca o arquivo no Explorer: a importação por linha de comando NÃO é garantida em todo programa (ex.: editores de vídeo).
    let destacado = false;
    if (fileArg && res.enviado) {
      try {
        spawn('explorer.exe', [`/select,${fileArg}`], { detached: true, stdio: 'ignore' }).unref();
        destacado = true;
      } catch { /* opcional */ }
    }

    const ok = res.enviado && (res.verificado || !res.processo);
    return {
      sucesso: ok,
      programa: r.best.name,
      ...res,
      arquivo: fileArg || null,
      arquivo_destacado_no_explorer: destacado,
      pasta_do_arquivo: fileArg ? dirname(fileArg) : null,
      mensagem: res.verificado
        ? `${r.best.name} aberto (processo ${res.processo} confirmado).`
        : res.enviado
          ? `Enviei o comando para abrir ${r.best.name}, mas ${res.aviso || 'não consegui confirmar'}.`
          : `Não consegui abrir ${r.best.name}: ${res.aviso}`,
      observacao: fileArg ? 'Abri o programa e destaquei o arquivo na pasta; se o programa não importar sozinho, arraste o arquivo para dentro dele.' : undefined,
    };
  },
};
