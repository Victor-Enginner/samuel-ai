// Teste P3 — function calling nativo sem a tabela de mapeamento no prompt
// Valida que o LLM escolhe a tool certa só com schema + hints de 1 linha.
import { initMemory } from '../src/memory/index.js';
import { loadTools } from '../src/tools/loader.js';
import { planGeneration } from '../src/pipeline/planGeneration.js';
import { checkOllamaHealth } from '../src/llm/router.js';

// Igual à produção: popula a lista de modelos instalados (senão o router cai num
// fallback hardcoded e ignora OLLAMA_TOOLS_MODEL). Auto-select fixo p/ determinismo.
process.env.OLLAMA_AUTO_SELECT = 'false';
process.env.OLLAMA_TOOLS_MODEL = process.env.OLLAMA_TOOLS_MODEL || 'llama3.1:8b';

await initMemory();
await checkOllamaHealth({ silent: true });
const tools = await loadTools();
console.log(`${tools.length} tools carregadas`);

let fail = 0;
const check = (ok, desc) => { console.log(`${ok ? 'PASS' : 'FAIL'} | ${desc}`); if (!ok) fail++; };

const CASES = [
  // [mensagem, tools aceitas, validador de args, descrição]
  // system_info também responde RAM (type=memory) — ambas são corretas
  ['quanto de ram estou usando?', ['python_skill', 'system_info'],
    a => /ram_usage|memory|ram/i.test(JSON.stringify(a)), 'ram → python_skill ou system_info'],
  ['me lembra de tomar água em 10 minutos', ['lembrete_criar'],
    a => /água|agua/i.test(JSON.stringify(a)), 'lembrete → lembrete_criar'],
  ['leia o arquivo teste.txt da área de trabalho', ['file_io'],
    a => /read|ler/i.test(JSON.stringify(a)) && /teste\.txt/i.test(JSON.stringify(a)), 'arquivo → file_io read'],
  ['silencia o som do computador', ['python_skill'],
    a => /volume|mute/i.test(JSON.stringify(a)), 'mutar → python_skill volume'],
  ['abrir o site youtube.com no navegador usando o hermes', ['hermes_abrir_site'],
    a => /youtube\.com/i.test(a.url), 'abrir site → hermes_abrir_site'],
  ['pesquisar sobre nodejs no google com o hermes', ['hermes_pesquisar_google'],
    a => /nodejs/i.test(a.termo), 'pesquisar google → hermes_pesquisar_google'],
  ['adicionar o site github.com ao modo de trabalho', ['modo_trabalho'],
    a => a.action === 'adicionar' && /github\.com/i.test(a.site), 'adicionar url modo trabalho → modo_trabalho'],
  ['iniciar o modo de trabalho', ['modo_trabalho', 'modo_operacao'],
    a => (a.action === 'ativar' || a.acao === 'ativar') && (!a.modo || a.modo === 'trabalho'),
    'iniciar modo trabalho → modo_trabalho ou modo_operacao'],
];

for (const [msg, expectedTools, argCheck, desc] of CASES) {
  const ctx = {
    userMessage: msg,
    effectiveMessage: msg,
    history: [],
    tools,
    voice: 'faber',
    intentType: 'command',
    isSimple: false,
    onStreamToken: null,
    onUpdate: () => {},
  };
  try {
    const t0 = Date.now();
    const r = await planGeneration(ctx);
    const ms = Date.now() - t0;
    const plan = r?.context?.plan;
    const call = (plan || [])[0];
    const name = call?.function?.name || call?.name || '';
    const rawArgs = call?.function?.arguments ?? call?.arguments ?? {};
    const args = typeof rawArgs === 'string' ? JSON.parse(rawArgs || '{}') : rawArgs;
    const ok = expectedTools.includes(name) && argCheck(args);
    check(ok, `${desc} → ${name || 'SEM TOOL CALL'} ${JSON.stringify(args).slice(0, 90)} (${ms}ms)`);
  } catch (e) {
    check(false, `${desc} → ERRO: ${e.message?.slice(0, 80)}`);
  }
}

console.log(fail === 0 ? '\nTODOS OS TESTES PASSARAM' : `\n${fail} FALHAS`);
process.exit(fail === 0 ? 0 : 1);
