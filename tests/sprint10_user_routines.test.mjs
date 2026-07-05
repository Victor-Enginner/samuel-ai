// Sprint 10 - rotinas do usuario com confirmacao antes da execucao
import { loadEnv } from '../src/utils/env.js';
import { initMemory } from '../src/memory/index.js';
import { loadTools } from '../src/tools/loader.js';
import { executeTool } from '../src/tools/executor.js';
import { skillFastPath } from '../src/pipeline/skillFastPath.js';
import { deleteRoutine, getRoutine, listRoutines, setRoutine } from '../src/pipeline/userMacros.js';

loadEnv();
await initMemory();

let fail = 0;
const check = (ok, desc) => {
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${desc}`);
  if (!ok) fail++;
};

const name = `rotina teste ${Date.now()}`;
const routine = setRoutine(name, 'abre youtube.com e github.com em janelas separadas');
check(routine.name === name, 'salva rotina nomeada');
check(!!getRoutine(name), 'recupera rotina salva');
check(listRoutines().includes(name), 'lista rotina salva');

const nativeTools = await loadTools();
const toolResult = await executeTool('rotinas_usuario', {
  acao: 'detalhar',
  nome: name,
}, nativeTools);
check(toolResult?.success === true, 'tool rotinas_usuario detalha rotina');

const executed = [];
const fakeTools = [
  {
    name: 'python_skill',
    parameters: {
      type: 'object',
      properties: { skill: { type: 'string' }, args: { type: 'object' } },
      required: ['skill'],
    },
    async execute(args) {
      executed.push({ tool: 'python_skill', args });
      return { success: true };
    },
  },
  {
    name: 'browser_open',
    parameters: {
      type: 'object',
      properties: { url: { type: 'string' } },
      required: ['url'],
    },
    async execute(args) {
      executed.push({ tool: 'browser_open', args });
      return { success: true };
    },
  },
];

const ctx = {
  sessionId: `s_sprint10_${Date.now()}`,
  userMessage: `ativa rotina ${name}`,
  effectiveMessage: `ativa rotina ${name}`,
  voice: 'samuel',
  tools: fakeTools,
  onUpdate: () => {},
};

const prepared = await skillFastPath(ctx);
check(prepared?.stop === true, 'ativar rotina para antes de executar');
check(/Diga "sim"/.test(prepared.response), 'pede confirmacao humana');
check(executed.length === 0, 'nao executa antes da confirmacao');

const confirmed = await skillFastPath({
  ...ctx,
  userMessage: 'sim',
  effectiveMessage: 'sim',
});

check(confirmed?.stop === true, 'executa apos confirmacao');
check(executed.length === 1, 'executa acao consolidada da rotina');
check(executed[0].args.skill === 'abrir_janelas_separadas', 'usa janelas separadas quando a rotina pede');

deleteRoutine(name);

console.log(fail === 0 ? '\nTODOS OS TESTES PASSARAM' : `\n${fail} FALHAS`);
process.exit(fail === 0 ? 0 : 1);
