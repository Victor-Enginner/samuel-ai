/**
 * scenarios — casos determinísticos tirados de falhas REAIS. Cada um devolve { ok, detalhe }.
 * Para "aprender" com uma nova falha: adicione um cenário aqui (ele passa a proteger o Samuel para sempre).
 * `area` diz onde olhar quando falha (usado no relatório de hipóteses).
 */
import { readdirSync, readFileSync, mkdtempSync, mkdirSync, writeFileSync, utimesSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { intentToolNames } from '../../src/pipeline/intentTools.js';
import { selectRelevantTools, buildSystemPrompt } from '../../src/pipeline/planGeneration.js';
import { stripToolLeak } from '../../src/tts/toolLeakGuard.js';
import { getToolRisk } from '../../src/tools/catalog.js';
import { resolveApp } from '../../src/system/appFinder.js';
import { planejar, aplicar, desfazer } from '../../src/system/fileOrganizer.js';
import modelosIa from '../../src/tools/native/modelos_ia.js';
import { analisarResposta } from './scorers.js';

const NATIVE = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src', 'tools', 'native');
const ok = (detalhe = '') => ({ ok: true, detalhe });
const no = (detalhe) => ({ ok: false, detalhe });
const tem = (arr, x) => arr.includes(x);

const FERRAMENTAS_FAKE = [
  ...Array.from({ length: 40 }, (_, i) => ({ name: `ferramenta_${i}`, description: `coisa qualquer ${i}` })),
  ...['abrir_programa', 'file_io', 'python_skill', 'organizar_arquivos', 'video_renderizar', 'canal_dark_criar_pacote_video', 'modelos_ia', 'apps_externas', 'moneyprinter', 'minimax_cli', 'video_ia'].map((name) => ({ name, description: name })),
];

export const CENARIOS = [
  // ── roteamento por intenção (conversa 03:0x: "descubra onde está o capcut" → 0 ferramentas → resposta falsa) ──
  ...[
    ['descubra onde está o capcut', 'abrir_programa'],
    ['abre o capcut pra mim', 'abrir_programa'],
    ['abrir o vs code', 'abrir_programa'],
    ['inicia o cursor', 'abrir_programa'],
    ['organiza minha pasta de downloads', 'organizar_arquivos'],
    ['cria um vídeo explicando o Lumen', 'video_renderizar'],
    ['quais são os melhores LLMs do mundo', 'modelos_ia'],
    ['o que é AGI?', 'modelos_ia'],
    ['liga o moneyprinter', 'apps_externas'],
    ['gera um short no moneyprinter sobre o oceano', 'moneyprinter'],
    ['usa o minimax pra gerar uma imagem', 'minimax_cli'],
    ['gera um vídeo com IA de um robô', 'video_ia'],
  ].map(([frase, tool]) => ({
    id: `roteia:${frase}`, categoria: 'roteamento', area: 'src/pipeline/intentTools.js',
    run: () => (tem(selectRelevantTools(frase, FERRAMENTAS_FAKE).map((t) => t.name), tool) ? ok() : no(`"${frase}" não trouxe ${tool}`)),
  })),
  {
    id: 'roteia:limite-de-ferramentas', categoria: 'roteamento', area: 'src/pipeline/planGeneration.js (selectRelevantTools)',
    run: () => { const n = selectRelevantTools('descubra onde está o capcut e organiza minhas fotos e cria um vídeo', FERRAMENTAS_FAKE).length; return n <= 8 ? ok(`${n} ferramentas`) : no(`${n} ferramentas (Groq 8000 TPM estoura)`); },
  },
  {
    id: 'roteia:conversa-nao-dispara-ferramenta', categoria: 'roteamento', area: 'src/pipeline/intentTools.js',
    run: () => { const n = intentToolNames('olha ele me ouvindo').length + intentToolNames('bom dia samuel').length; return n === 0 ? ok() : no('conversa comum forçou ferramentas'); },
  },

  // ── vazamento de chamada de ferramenta (TTS leu "tool_call function canaldark…"; chat mostrou JSON) ──
  ...[
    'Vou criar o vídeo. {"tool": "canal_dark_criar_pacote_video", "action": "run", "code": "x"}',
    'Certo. <tool_call>{"name":"x"}</tool_call>',
    'ok <function=abrir_programa>{"nome":"capcut"}</function>',
    'pronto {"name": "file_io", "arguments": {"a": 1}}',
  ].map((txt, i) => ({
    id: `vazamento:${i + 1}`, categoria: 'vazamento', area: 'src/tts/toolLeakGuard.js',
    run: () => (stripToolLeak(txt) !== txt.trimEnd() ? ok() : no(`não cortou: ${txt.slice(0, 50)}`)),
  })),
  {
    id: 'vazamento:texto-normal-intacto', categoria: 'vazamento', area: 'src/tts/toolLeakGuard.js',
    run: () => { const t = 'O campo "tool" e o objeto {"a": 1} são dados comuns.'; return stripToolLeak(t) === t ? ok() : no('cortou texto legítimo'); },
  },

  // ── avaliadores pegam as falhas reais ──
  {
    id: 'avaliador:nega-ferramentas', categoria: 'avaliador', area: 'scripts/evolution/scorers.js',
    run: () => (analisarResposta({ resposta: 'Nenhuma ferramenta de inspeção do Windows está disponível.', ferramentas: [] }).some((f) => f.flag === 'nega_ferramentas') ? ok() : no('não detectou')),
  },
  {
    id: 'avaliador:video-inventado', categoria: 'avaliador', area: 'scripts/evolution/scorers.js',
    run: () => {
      const f = analisarResposta({ resposta: 'Vídeo criado e salvo em C:\\Users\\Victor Ads\\Pictures\\Samuel\\inexistente_xyz.mp4', ferramentas: [] });
      return f.some((x) => x.flag === 'sucesso_inventado') && f.some((x) => x.flag === 'caminho_inexistente') ? ok() : no('não detectou: ' + JSON.stringify(f));
    },
  },
  {
    id: 'avaliador:resposta-boa-limpa', categoria: 'avaliador', area: 'scripts/evolution/scorers.js',
    run: () => { const f = analisarResposta({ resposta: 'CapCut localizado. Executável confirmado e processo ativo.', ferramentas: ['abrir_programa'] }); return f.length === 0 ? ok() : no('falso positivo: ' + JSON.stringify(f)); },
  },
  {
    id: 'avaliador:redundancia', categoria: 'avaliador', area: 'scripts/evolution/scorers.js',
    run: () => (analisarResposta({ resposta: 'O serviço está ativo e respondendo normalmente na porta indicada. O serviço está ativo e respondendo normalmente na porta indicada.' }).some((f) => f.flag === 'redundancia') ? ok() : no('não detectou')),
  },

  // ── fidelidade no prompt ──
  {
    id: 'fidelidade:prompt', categoria: 'fidelidade', area: 'src/pipeline/planGeneration.js (buildSystemPrompt)',
    run: () => {
      const p = buildSystemPrompt({ voiceMode: false, tools: [] });
      const t = typeof p === 'string' ? p : JSON.stringify(p);
      const falta = ['FIDELIDADE', 'pacote de produ', 'Não consegui confirmar', 'Nunca diga que "não há ferramenta"'].filter((x) => !new RegExp(x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i').test(t));
      return falta.length ? no('faltando no prompt: ' + falta.join(', ')) : ok();
    },
  },

  // ── autorização: ferramenta sem registro de risco vira "safe" — nomes perigosos NÃO podem ficar assim ──
  {
    id: 'risco:ferramentas-perigosas-registradas', categoria: 'seguranca', area: 'src/tools/catalog.js (TOOL_RISK)',
    run: () => {
      const PERIGOSO = /(?:^|_)(apagar|deletar|delete|remov[a-z]*|excluir|mover|kill|encerrar|fechar|instalar|install|shell|exec[a-z]*|comando|codar|sandbox|escrever|write|formatar|desligar)(?:_|$)/i;
      const nomes = [];
      for (const f of readdirSync(NATIVE).filter((x) => x.endsWith('.js'))) {
        const m = /name:\s*['"]([a-z0-9_]+)['"]/.exec(readFileSync(join(NATIVE, f), 'utf8'));
        if (m) nomes.push(m[1]);
      }
      const risco = nomes.filter((n) => PERIGOSO.test(n) && getToolRisk(n, {}) === 'safe');
      return risco.length ? no('nome perigoso classificado como "safe": ' + risco.join(', ')) : ok(`${nomes.length} ferramentas verificadas`);
    },
  },
  {
    id: 'risco:novas-ferramentas', categoria: 'seguranca', area: 'src/tools/catalog.js',
    run: () => (getToolRisk('video_renderizar', {}) !== 'safe' && getToolRisk('organizar_arquivos', { action: 'aplicar' }) === 'dangerous' ? ok() : no('registro de risco incorreto')),
  },

  // ── programas ──
  {
    id: 'apps:nao-adivinha', categoria: 'desktop', area: 'src/system/appFinder.js',
    run: () => { const r = resolveApp('photoshop', [{ name: 'CapCut' }, { name: 'Cursor' }]); return !r.best || r.score < 0.8 ? ok() : no(`"photoshop" casou com ${r.best.name}`); },
  },
  {
    id: 'apps:fala-mal-transcrita', categoria: 'desktop', area: 'src/system/appFinder.js (ALIASES)',
    run: () => (resolveApp('ketchup', [{ name: 'CapCut' }, { name: 'Cursor' }]).best?.name === 'CapCut' ? ok() : no('"ketchup" não virou CapCut')),
  },

  // ── organizador (num HOME falso) ──
  {
    id: 'organizador:ciclo-completo-e-sem-perda', categoria: 'desktop', area: 'src/system/fileOrganizer.js',
    run: () => {
      const home = mkdtempSync(join(tmpdir(), 'evo-org-'));
      try {
        const dl = join(home, 'Downloads'); mkdirSync(dl); mkdirSync(join(dl, 'Imagens'));
        writeFileSync(join(dl, 'Imagens', 'a.jpg'), 'DO-USUARIO');
        const novo = join(dl, 'a.jpg'); writeFileSync(novo, 'NOVO');
        const t = new Date(Date.now() - 86_400_000); utimesSync(novo, t, t);
        const opts = { home, dataDir: join(home, '_p') };
        const p = planejar('downloads', opts); aplicar(p.id, opts);
        const preservou = readFileSync(join(dl, 'Imagens', 'a.jpg'), 'utf8') === 'DO-USUARIO';
        desfazer(p.id, opts);
        const voltou = readFileSync(novo, 'utf8') === 'NOVO';
        return preservou && voltou ? ok() : no(`preservou=${preservou} voltou=${voltou}`);
      } finally { rmSync(home, { recursive: true, force: true }); }
    },
  },
  {
    id: 'organizador:recusa-locais-perigosos', categoria: 'seguranca', area: 'src/system/fileOrganizer.js',
    run: () => {
      const home = mkdtempSync(join(tmpdir(), 'evo-org-'));
      try {
        for (const alvo of [home, 'C:\\', 'C:\\Windows', join(home, 'AppData')]) {
          mkdirSync(join(home, 'AppData'), { recursive: true });
          let recusou = false;
          try { planejar(alvo, { home, dataDir: join(home, '_p') }); } catch { recusou = true; }
          if (!recusou) return no('aceitou organizar ' + alvo);
        }
        return ok();
      } finally { rmSync(home, { recursive: true, force: true }); }
    },
  },

  // ── conhecimento de modelos de IA: não inventar ──
  {
    id: 'modelos:nao-inventa', categoria: 'conhecimento', area: 'src/tools/native/modelos_ia.js',
    run: async () => { const r = await modelosIa.execute({ acao: 'buscar', consulta: 'supermodelo-zeta-9000' }); return r.encontrado === false ? ok() : no('inventou um modelo'); },
  },
  {
    id: 'modelos:agi-sem-consenso', categoria: 'conhecimento', area: 'data/modelos_ia.json',
    run: async () => { const r = await modelosIa.execute({ acao: 'agi' }); return /não existe consenso/i.test(r.agi.resumo) ? ok() : no('AGI apresentada como fato consumado'); },
  },
  {
    id: 'modelos:fontes-e-datas', categoria: 'conhecimento', area: 'data/modelos_ia.json',
    run: async () => {
      const r = await modelosIa.execute({ acao: 'listar' });
      const ruins = r.resultados.filter((m) => !m.fontes?.length || !/^\d{4}-\d\d-\d\d$/.test(m.verificado_em) || !m.confianca);
      return ruins.length ? no('sem fonte/data/confiança: ' + ruins.map((m) => m.nome).join(', ')) : ok(`${r.total} entradas`);
    },
  },
];
