// Sprint 2 - memoria de trabalho real
import { initMemory, memory, sessions } from '../src/memory/index.js';
import { loadTools } from '../src/tools/loader.js';
import { executeTool } from '../src/tools/executor.js';
import { getWorkingMemorySnapshot } from '../src/system/workingMemory.js';
import { WORKING_MEMORY_MSGS } from '../src/pipeline/summarize.js';
import { injectRuntimeArgs } from '../src/pipeline/execution.js';
import { loadEnv } from '../src/utils/env.js';

loadEnv();
await initMemory();

const sid = `s_test_${Date.now()}_sprint2`;
let fail = 0;
const check = (ok, desc) => {
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${desc}`);
  if (!ok) fail++;
};

memory.clearHistory(sid);
memory.clearSession(sid);

for (let i = 1; i <= WORKING_MEMORY_MSGS + 4; i++) {
  memory.addMessage(sid, i % 2 ? 'user' : 'assistant', `mensagem ${i}`);
}
sessions.set(sid, 'rolling_summary', 'Resumo antigo da conversa: o usuario esta evoluindo o Samuel por sprints.');
sessions.set(sid, 'rolling_upto', 4);

const snap = getWorkingMemorySnapshot(sid);
check(snap.ok === true, 'snapshot valido');
check(snap.totalMessages === WORKING_MEMORY_MSGS + 4, 'conta todas as mensagens da sessao');
check(snap.recentCount === WORKING_MEMORY_MSGS, 'limita memoria recente ao teto configurado');
check(snap.hasRollingSummary === true, 'detecta resumo rolante');
check(snap.rollingSummary.includes('evoluindo o Samuel'), 'retorna resumo rolante');

const tools = await loadTools();
const toolResult = await executeTool('memoria_trabalho_status', { session_id: sid, incluir_mensagens: true }, tools);
check(toolResult?.success === true, 'tool memoria_trabalho_status executa');
check(toolResult?.memory?.recentMessages?.length === WORKING_MEMORY_MSGS, 'tool retorna mensagens recentes');

const runtimeTool = {
  name: 'runtime_session_probe',
  description: 'teste',
  parameters: {
    type: 'object',
    properties: {
      session_id: { type: 'string' },
    },
    required: ['session_id'],
  },
  async execute(args) {
    return { success: true, session_id: args.session_id };
  },
};

const injectedArgs = injectRuntimeArgs('runtime_session_probe', {}, {
  sessionId: sid,
  tools: [runtimeTool],
});
check(injectedArgs.session_id === sid, 'execution injeta session_id automaticamente');

memory.clearHistory(sid);
memory.clearSession(sid);
const afterClear = getWorkingMemorySnapshot(sid);
check(afterClear.totalMessages === 0, 'clear remove historico');
check(afterClear.hasRollingSummary === false, 'clear remove resumo rolante');

console.log(fail === 0 ? '\nTODOS OS TESTES PASSARAM' : `\n${fail} FALHAS`);
process.exit(fail === 0 ? 0 : 1);
