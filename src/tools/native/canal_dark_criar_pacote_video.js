/**
 * Tool: canal_dark_criar_pacote_video
 * Cria uma pasta de producao para video faceless/dark com roteiro, cenas,
 * prompts, legenda e checklist de edicao.
 */

import {
  existsSync,
  mkdirSync,
  writeFileSync,
} from 'fs';
import { exec } from 'child_process';
import { join, resolve } from 'path';
import os from 'os';
import { promisify } from 'util';

const DEFAULT_BASE_DIR = join(os.homedir(), 'Videos', 'Samuel', 'canal-dark');
const execAsync = promisify(exec);

function clampNumber(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function slugify(value) {
  return String(value || 'video')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 70) || 'video';
}

function todayStamp() {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function formatSrtTime(totalSeconds) {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = Math.floor(totalSeconds % 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},000`;
}

function buildScenes({ tema, duracaoSegundos, estilo, plataforma }) {
  const isShort = duracaoSegundos <= 90 || /short|reels|tiktok/i.test(plataforma);
  // Nº de cenas respeita a duração pedida (mín. 4s/cena):
  // 15s → 3 cenas de 5s | 30s → 6 | 60s → 6 | longos → 1 cena a cada ~12s.
  const sceneCount = isShort
    ? clampNumber(Math.round(duracaoSegundos / 5), 2, 6, 6)
    : clampNumber(Math.ceil(duracaoSegundos / 12), 6, 12, 8);
  const secondsPerScene = Math.max(4, Math.round(duracaoSegundos / sceneCount));

  const beats = [
    {
      titulo: 'Gancho',
      objetivo: 'Prender a atencao nos primeiros segundos.',
      visual: `Imagem cinematica de abertura sobre ${tema}, alto contraste, clima de misterio.`,
      texto: `E se ${tema} escondesse um detalhe que quase ninguem percebe?`,
    },
    {
      titulo: 'Contexto rapido',
      objetivo: 'Explicar o assunto sem perder ritmo.',
      visual: `Cena documental mostrando pistas, recortes, mapas, telas e referencias visuais sobre ${tema}.`,
      texto: `Esse tema chama atencao porque mistura curiosidade, tensao e uma pergunta simples: o que esta por tras disso?`,
    },
    {
      titulo: 'Fato 1',
      objetivo: 'Entregar a primeira informacao forte.',
      visual: `Close dramatico em detalhes ligados a ${tema}, luz fria, profundidade de campo, estilo ${estilo}.`,
      texto: `O primeiro ponto e o mais facil de ignorar, mas muda completamente a forma como a historia e vista.`,
    },
    {
      titulo: 'Fato 2',
      objetivo: 'Aumentar a tensao narrativa.',
      visual: `Sequencia lenta, sombras, elementos simbolicos e atmosfera tensa sobre ${tema}.`,
      texto: `Quando esse detalhe aparece junto com outros sinais, a historia fica bem mais interessante.`,
    },
    {
      titulo: 'Virada',
      objetivo: 'Criar uma revelacao ou comparacao.',
      visual: `Montagem com antes e depois, dados visuais e contraste dramatico sobre ${tema}.`,
      texto: `Mas a parte mais curiosa vem agora: muita gente olha para isso e tira a conclusao errada.`,
    },
    {
      titulo: 'Fechamento',
      objetivo: 'Encerrar com pergunta e retencao.',
      visual: `Imagem final memoravel sobre ${tema}, composicao limpa, espaco para texto e thumbnail.`,
      texto: `No fim, a pergunta que fica e simples: isso foi coincidencia, exagero ou uma pista real?`,
    },
  ];

  return beats.slice(0, sceneCount).map((beat, index) => {
    const start = index * secondsPerScene;
    const end = index === sceneCount - 1 ? duracaoSegundos : Math.min(duracaoSegundos, start + secondsPerScene);
    return {
      numero: index + 1,
      inicio: start,
      fim: end,
      duracao: end - start,
      ...beat,
    };
  });
}

function buildIdeas({ tema, nicho }) {
  const base = String(tema || nicho || 'curiosidades misteriosas').trim();
  const templates = [
    `5 detalhes sobre ${base} que quase ninguem percebe`,
    `O lado escondido de ${base}`,
    `${base}: o detalhe que muda toda a historia`,
    `3 fatos sobre ${base} que parecem mentira`,
    `A explicacao mais estranha envolvendo ${base}`,
    `Por que ${base} viraliza tanto em videos curtos`,
    `${base}: antes de acreditar, veja isso`,
    `O erro que todo mundo comete ao falar de ${base}`,
    `A parte sombria de ${base} que poucos mostram`,
    `${base} em 60 segundos: direto ao ponto`,
  ];

  return templates.map((titulo, index) => ({
    id: index + 1,
    titulo,
    angulo: index % 3 === 0 ? 'misterio' : index % 3 === 1 ? 'curiosidade' : 'explicacao',
    formato: index < 6 ? 'shorts' : 'video longo',
    gancho: `Voce provavelmente ja ouviu falar de ${base}, mas esse detalhe quase nunca aparece.`,
  }));
}

function buildNarration({ tema, duracaoSegundos, estilo, plataforma, tom }) {
  const shortEnding = /short|reels|tiktok/i.test(plataforma)
    ? 'Se voce quer a parte dois, salva esse video e me fala nos comentarios.'
    : 'Se esse tema te prendeu, o proximo video aprofunda os detalhes mais estranhos dessa historia.';

  return [
    `E se ${tema} tivesse um lado que quase ninguem mostra?`,
    `Hoje eu vou te mostrar isso de um jeito direto, com clima ${tom || estilo}, sem enrolacao.`,
    `Primeiro: o detalhe mais importante normalmente nao esta no que todo mundo ve, mas no que passa despercebido.`,
    `Quando a gente junta os sinais, o assunto fica mais estranho do que parecia no comeco.`,
    `E aqui vem a virada: algumas explicacoes parecem simples, mas deixam perguntas abertas.`,
    `Por isso esse tipo de historia funciona tao bem em video curto: ela entrega curiosidade, tensao e uma pergunta final.`,
    shortEnding,
    `Duracao alvo: ${duracaoSegundos} segundos.`,
  ].join('\n\n');
}

function buildRoteiro({ tema, duracaoSegundos, estilo, plataforma, nicho, tom, scenes, narration }) {
  const sceneLines = scenes.map(scene =>
    `### Cena ${scene.numero} - ${scene.titulo}\n` +
    `Tempo: ${formatSrtTime(scene.inicio)} --> ${formatSrtTime(scene.fim)}\n` +
    `Objetivo: ${scene.objetivo}\n` +
    `Narracao: ${scene.texto}\n` +
    `Visual: ${scene.visual}\n`
  ).join('\n');

  return `# Roteiro - ${tema}

## Configuracao

- Tema: ${tema}
- Nicho: ${nicho || 'curiosidades / misterio / faceless'}
- Plataforma: ${plataforma}
- Duracao alvo: ${duracaoSegundos} segundos
- Estilo: ${estilo}
- Tom: ${tom || 'curioso, intenso e claro'}

## Gancho sugerido

E se ${tema} escondesse um detalhe que quase ninguem percebe?

## Narracao base

${narration}

## Cenas

${sceneLines}
`;
}

function buildPrompts({ tema, estilo, scenes }) {
  return scenes.map(scene =>
    `## Cena ${scene.numero} - ${scene.titulo}

Prompt:
${scene.visual}, ${estilo}, cinematic documentary, realistic details, dramatic lighting, vertical composition, high contrast, sharp focus, no watermark, no logo, no distorted text.

Negative prompt:
low quality, blurry, watermark, logo, unreadable text, deformed hands, extra fingers, distorted face, oversaturated, messy composition.
`
  ).join('\n');
}

function buildSrt({ scenes }) {
  return scenes.map((scene, index) =>
    `${index + 1}\n${formatSrtTime(scene.inicio)} --> ${formatSrtTime(scene.fim)}\n${scene.texto}\n`
  ).join('\n');
}

function buildTitles({ tema, plataforma }) {
  const isShort = /short|reels|tiktok/i.test(plataforma);
  const titles = [
    `O lado escondido de ${tema}`,
    `${tema}: o detalhe que quase ninguem percebe`,
    `Isso sobre ${tema} e mais estranho do que parece`,
  ];

  return `# Titulo, descricao e tags

## Titulos sugeridos

${titles.map(t => `- ${t}`).join('\n')}

## Descricao sugerida

Neste video ${isShort ? 'curto' : 'faceless'}, exploramos ${tema} com uma narrativa direta, visual cinematografico e ritmo de retencao.

## Tags

${[
  tema,
  'curiosidades',
  'misterio',
  'historia',
  'canal dark',
  'faceless',
  'shorts',
  'documentario',
].map(t => `#${slugify(t).replace(/-/g, '')}`).join(' ')}

## Thumbnail

- Texto curto: "NINGUEM PERCEBEU ISSO"
- Composicao: contraste alto, um elemento central claro, fundo escuro, expressao de misterio.
- Evitar: texto pequeno, muitos elementos, imagem confusa.
`;
}

function buildChecklist({ tema }) {
  return `# Checklist CapCut - ${tema}

## Antes de editar

- Importar narracao.txt ou gravar a voz.
- Importar imagens/videos gerados.
- Criar projeto vertical 9:16 se for Shorts/Reels/TikTok.
- Usar musica baixa, sem competir com a voz.

## Montagem

- Primeiros 2 segundos com imagem forte.
- Trocar cena a cada 4-8 segundos.
- Usar zoom lento ou movimento leve nas imagens.
- Legendas grandes e legiveis.
- Destacar palavras de impacto.
- Cortar qualquer pausa longa.

## Revisao

- O gancho esta claro?
- A voz esta audivel?
- As legendas nao cobrem o assunto principal?
- O video entrega algo antes dos 10 segundos?
- O final cria comentario, salvamento ou proximo video?

## Publicacao

- Escolher um dos titulos sugeridos.
- Conferir descricao e tags.
- Nao publicar automaticamente sem revisao humana.
`;
}

function buildIdeasFile({ tema, nicho }) {
  const ideas = buildIdeas({ tema, nicho });
  return `# Ideias de videos - ${nicho || tema}

${ideas.map(i => `## ${i.id}. ${i.titulo}

- Angulo: ${i.angulo}
- Formato: ${i.formato}
- Gancho: ${i.gancho}
`).join('\n')}
`;
}

function buildImportOrder({ scenes }) {
  return `# Ordem de importacao no CapCut

1. Importe a narracao ou grave a voz usando narracao.txt.
2. Importe os assets gerados na pasta assets/.
3. Use esta ordem de cenas:

${scenes.map(scene => `- Cena ${scene.numero}: ${scene.titulo} (${scene.duracao}s)`).join('\n')}

4. Importe legendas.srt se quiser legenda pronta.
5. Ajuste cortes no ritmo da voz.
`;
}

function buildAssetsReadme({ tema }) {
  return `# Assets - ${tema}

Coloque aqui imagens, videos, musicas e arquivos baixados dos sites de IA.

Padrao recomendado:

- cena_01.png ou cena_01.mp4
- cena_02.png ou cena_02.mp4
- musica_fundo.mp3
- thumbnail_base.png

O arquivo capcut_import_order.txt mostra a ordem recomendada para montagem.
`;
}

function buildReadme({ tema, folder, files }) {
  return `# Pacote de producao - ${tema}

Pasta:
${folder}

Arquivos criados:

${files.map(file => `- ${file}`).join('\n')}

Fluxo recomendado:

1. Leia o roteiro.
2. Gere imagens/videos usando prompts_imagens.md.
3. Grave ou gere a narracao usando narracao.txt.
4. Importe tudo no CapCut.
5. Use legendas.srt se quiser legenda pronta.
6. Revise manualmente antes de publicar.
`;
}

export default {
  name: 'canal_dark_criar_pacote_video',
  description: 'ATENCAO: gera apenas o PACOTE de PRODUCAO (texto) e NAO renderiza nenhum arquivo de video — para o video de verdade use video_renderizar. Cria um pacote local de producao para video faceless/canal dark: roteiro, cenas, prompts de imagem, narracao em texto, legenda SRT, titulo, descricao, tags e checklist para CapCut.',
  parameters: {
    type: 'object',
    properties: {
      tema: {
        type: 'string',
        description: 'Tema central do video. Ex: "5 descobertas assustadoras no oceano".',
      },
      duracao: {
        type: 'string',
        description: 'Duracao desejada. Ex: "60 segundos", "1 minuto", "3 minutos".',
      },
      duracao_segundos: {
        type: 'number',
        description: 'Duracao desejada em segundos. Se informado, tem prioridade sobre duracao.',
      },
      estilo: {
        type: 'string',
        description: 'Estilo visual/narrativo. Ex: "documentario tenso", "misterio cinematografico".',
      },
      plataforma: {
        type: 'string',
        description: 'Plataforma alvo. Ex: "shorts", "youtube", "reels", "tiktok".',
      },
      nicho: {
        type: 'string',
        description: 'Nicho do canal. Ex: "curiosidades", "historias reais", "tecnologia".',
      },
      tom: {
        type: 'string',
        description: 'Tom da narracao. Ex: "sombrio", "curioso", "urgente", "documental".',
      },
      output_dir: {
        type: 'string',
        description: 'Pasta base onde o pacote sera criado. Padrao: Videos/Samuel/canal-dark.',
      },
      abrir_pasta: {
        type: 'boolean',
        description: 'Se true, abre a pasta criada no Explorer.',
      },
      abrir_capcut: {
        type: 'boolean',
        description: 'Se true, tenta abrir o CapCut depois de criar o pacote.',
      },
    },
    required: ['tema'],
  },

  async execute({
    tema,
    duracao,
    duracao_segundos,
    estilo = 'documentario tenso',
    plataforma = 'shorts',
    nicho = 'curiosidades / misterio',
    tom = 'curioso e intenso',
    output_dir,
    abrir_pasta = false,
    abrir_capcut = false,
  }) {
    if (!tema || String(tema).trim().length < 3) {
      return { error: 'Informe um tema com pelo menos 3 caracteres.' };
    }

    const parsedDuration = duracao_segundos ||
      (String(duracao || '').match(/(\d+)/)?.[1]
        ? Number(String(duracao).match(/(\d+)/)[1]) * (/min/i.test(duracao) ? 60 : 1)
        : 60);
    const duracaoSegundos = clampNumber(parsedDuration, 30, 600, 60);

    const cleanTema = String(tema).trim();
    const baseDir = resolve(output_dir || DEFAULT_BASE_DIR);
    const folder = join(baseDir, `${todayStamp()}_${slugify(cleanTema)}`);
    const assetsDir = join(folder, 'assets');

    if (!existsSync(folder)) mkdirSync(folder, { recursive: true });
    if (!existsSync(assetsDir)) mkdirSync(assetsDir, { recursive: true });

    const scenes = buildScenes({ tema: cleanTema, duracaoSegundos, estilo, plataforma });
    const narration = buildNarration({ tema: cleanTema, duracaoSegundos, estilo, plataforma, tom });

    const files = [
      ['roteiro.md', buildRoteiro({ tema: cleanTema, duracaoSegundos, estilo, plataforma, nicho, tom, scenes, narration })],
      ['cenas.json', JSON.stringify({ tema: cleanTema, duracaoSegundos, estilo, plataforma, nicho, tom, scenes }, null, 2)],
      ['ideias_nicho.md', buildIdeasFile({ tema: cleanTema, nicho })],
      ['prompts_imagens.md', buildPrompts({ tema: cleanTema, estilo, scenes })],
      ['narracao.txt', narration],
      ['legendas.srt', buildSrt({ scenes })],
      ['titulo_descricao_tags.md', buildTitles({ tema: cleanTema, plataforma })],
      ['checklist_capcut.md', buildChecklist({ tema: cleanTema })],
      ['capcut_import_order.txt', buildImportOrder({ scenes })],
      ['producao_status.json', JSON.stringify({
        tema: cleanTema,
        status: 'pacote_criado',
        checklist: {
          roteiro: true,
          prompts: true,
          narracao_texto: true,
          legendas: true,
          assets_gerados: false,
          editado_capcut: false,
          revisado: false,
          publicado: false,
        },
        updatedAt: new Date().toISOString(),
      }, null, 2)],
    ];

    for (const [fileName, content] of files) {
      writeFileSync(join(folder, fileName), content, 'utf8');
    }

    writeFileSync(
      join(assetsDir, 'README.md'),
      buildAssetsReadme({ tema: cleanTema }),
      'utf8'
    );

    writeFileSync(
      join(folder, 'README.md'),
      buildReadme({ tema: cleanTema, folder, files: [...files.map(([name]) => name), 'assets/'] }),
      'utf8'
    );

    const opened = [];
    if (abrir_pasta) {
      try {
        await execAsync(`start "" "${folder}"`, { shell: true });
        opened.push('pasta');
      } catch { /* opcional */ }
    }

    let capcut = null;
    if (abrir_capcut) {
      // `start "" "capcut"` só funciona com CapCut no PATH (o do usuário fica em AppData\Local\CapCut\Apps) e nunca dizia se abriu.
      try {
        const { listInstalledApps, resolveApp, launchEntry } = await import('../../system/appFinder.js');
        const r = resolveApp('capcut', await listInstalledApps());
        if (r.best && r.score >= 0.8) {
          capcut = await launchEntry(r.best);
          if (capcut.verificado) opened.push('capcut');
        } else {
          capcut = { enviado: false, verificado: false, aviso: 'CapCut não encontrado entre os programas instalados' };
        }
      } catch (e) {
        capcut = { enviado: false, verificado: false, aviso: e.message };
      }
    }

    return {
      success: true,
      tema: cleanTema,
      folder,
      assetsDir,
      duracaoSegundos,
      arquivos: [...files.map(([name]) => join(folder, name)), join(folder, 'README.md'), join(assetsDir, 'README.md'), assetsDir],
      opened,
      capcut,
      tipo: 'pacote_de_producao',
      contem_video: false,
      message: `Pacote de PRODUCAO (texto: roteiro, cenas, SRT, checklist) criado para "${cleanTema}" em: ${folder}. Isto NAO e um video renderizado.`,
    };
  },
};
