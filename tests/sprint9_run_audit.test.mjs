// Sprint 9 - auditoria das execucoes do pipeline
import { loadEnv } from '../src/utils/env.js';
import { initMemory } from '../src/memory/index.js';
import { loadTools } from '../src/tools/loader.js';
import { executeTool } from '../src/tools/executor.js';
import {
  createRunAudit,
  finishRunAudit,
  getLatestRunAudit,
  listRunAudits,
  recordStage,
  summarizeRunAudit,
} from '../src/system/runAudit.js';

loadEnv();
await initMemory();

const tools = await loadTools();
const sessionId = `s_test_audit_${Date.now()}`;

let fail = 0;
const check = (ok, desc) => {
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${desc}`);
  if (!ok) fail++;
};

const audit = createRunAudit({ sessionId, userMessage: 'oi samuel' });
recordStage(audit, { name: 'emotionDetect', ms: 1 });
recordStage(audit, { name: 'arbiter', ms: 2 });
recordStage(audit, { name: 'reflex', ms: 3, stopped: true });
const finished = finishRunAudit(audit, {
  ctx: {
    userMessage: 'oi samuel',
    effectiveMessage: 'oi samuel',
    intentType: 'greeting',
    isSimple: true,
    regexSimple: true,
    toolsUsed: [],
    arbiterDecision: { route: 'simple', source: 'regex_exact' },
  },
  finalResponse: 'Oi, Victor.',
});

check(finished.status === 'ok', 'finaliza auditoria como ok');
check(finished.stages.length === 3, 'registra os estagios');
check(finished.stages.at(-1).stopped === true, 'registra parada antecipada');
check(finished.decisions.intentType === 'greeting', 'guarda decisao cognitiva');

const latest = getLatestRunAudit(sessionId);
check(latest?.id === finished.id, 'recupera ultima execucao por sessao');
check(listRunAudits({ sessionId, limit: 5 }).length >= 1, 'lista execucoes por sessao');
check(summarizeRunAudit(latest).includes('Arbiter'), 'gera resumo legivel');

const toolResult = await executeTool('auditoria_pipeline', {
  acao: 'ultima',
  session_id: sessionId,
}, tools);

check(toolResult?.success === true, 'tool auditoria_pipeline executa');
check(toolResult?.run?.id === finished.id, 'tool retorna ultima execucao da sessao');
check(toolResult?.message?.includes('Execução ok'), 'tool retorna resumo humano');

console.log(fail === 0 ? '\nTODOS OS TESTES PASSARAM' : `\n${fail} FALHAS`);
process.exit(fail === 0 ? 0 : 1);
