// Sprint 1 - diagnostico geral do Samuel
import { initMemory } from '../src/memory/index.js';
import { loadTools } from '../src/tools/loader.js';
import { executeTool } from '../src/tools/executor.js';
import { collectSystemDiagnostic } from '../src/system/diagnostic.js';
import { loadEnv } from '../src/utils/env.js';

loadEnv();
await initMemory();
const tools = await loadTools();

let fail = 0;
const check = (ok, desc) => {
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${desc}`);
  if (!ok) fail++;
};

const report = await collectSystemDiagnostic({ tools });

check(['online', 'degraded', 'broken'].includes(report.status), `status valido: ${report.status}`);
check(typeof report.summary === 'string' && report.summary.includes('Samuel esta'), 'summary humano gerado');
check(report.server?.httpPort > 0, 'porta HTTP no relatorio');
check(report.tools?.loaded === tools.length, 'quantidade de tools carregadas bate com loader');
check(typeof report.memory?.ok === 'boolean', 'memoria reportada');
check(typeof report.providers?.available === 'number', 'providers reportados');
check(typeof report.voices?.available === 'number', 'vozes reportadas');

const result = await executeTool('diagnostico_sistema', { detalhado: true }, tools);
check(result?.success === true, 'tool diagnostico_sistema executa');
check(result?.report?.status === report.status || result?.report?.status, 'tool retorna report estruturado');

console.log(fail === 0 ? '\nTODOS OS TESTES PASSARAM' : `\n${fail} FALHAS`);
process.exit(fail === 0 ? 0 : 1);
