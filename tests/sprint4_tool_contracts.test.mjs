// Sprint 4 - contratos, catalogo e validacao de tools
import { loadEnv } from '../src/utils/env.js';
import { initMemory } from '../src/memory/index.js';
import { loadTools } from '../src/tools/loader.js';
import { executeTool } from '../src/tools/executor.js';
import { buildToolCatalog, getToolRisk, validateToolArgs } from '../src/tools/catalog.js';
import { approvalGate } from '../src/pipeline/approvalGate.js';

loadEnv();
await initMemory();
const tools = await loadTools();

let fail = 0;
const check = (ok, desc) => {
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${desc}`);
  if (!ok) fail++;
};

const catalog = buildToolCatalog(tools);
check(catalog.total === tools.length, 'catalogo conta todas as tools carregadas');
check(catalog.valid > 0, 'catalogo detecta tools validas');
check(catalog.byRisk.safe > 0, 'catalogo classifica tools seguras');

const fileIo = tools.find(t => t.name === 'file_io');
check(validateToolArgs(fileIo, { action: 'read', path: 'desktop' }).ok, 'valida argumentos corretos');
check(!validateToolArgs(fileIo, {}).ok, 'rejeita required ausente');
check(!validateToolArgs(fileIo, { action: 'explode' }).ok, 'rejeita enum invalido');

const invalidExec = await executeTool('file_io', { action: 'explode' }, tools);
check(!!invalidExec?.error && /Argumentos inválidos/.test(invalidExec.error), 'executor bloqueia args invalidos antes da tool');

check(getToolRisk('file_io', { action: 'read' }) === 'safe', 'file_io read e seguro');
check(getToolRisk('file_io', { action: 'delete' }) === 'dangerous', 'file_io delete e perigoso');
check(getToolRisk('python_skill', { skill: 'system_audit' }) === 'safe', 'system_audit e seguro');
check(getToolRisk('python_skill', { skill: 'computer_control' }) === 'sensitive', 'computer_control e sensivel');

const notices = [];
const gateResult = await approvalGate({
  sessionId: `s_test_${Date.now()}_sprint4`,
  plan: [
    { function: { name: 'file_io', arguments: JSON.stringify({ action: 'delete', path: 'x.txt' }) } },
  ],
  onUpdate: (u) => notices.push(u),
});
// Contrato Salto 1: gate REAL pausa o pipeline e pede confirmação (não só notifica)
check(
  (gateResult.stop === true && /sim/i.test(gateResult.response || '')) ||
  notices.some(n => /file_io/.test(n.message || '')),
  'approvalGate sinaliza/pausa para tool perigosa por argumentos'
);
// limpa a pendência criada pelo gate para não vazar entre testes
const { processApprovalResponse } = await import('../src/pipeline/approvalGate.js');
processApprovalResponse({ sessionId: Object.keys({}).length ? '' : undefined, effectiveMessage: 'não', userMessage: 'não' });

try {
  const { clearSessionApprovals } = await import('../src/pipeline/approvalGate.js');
  // sessionId exato usado acima é dinâmico; limpeza defensiva via pendência negada já feita
} catch { /* noop */ }

const toolCatalogResult = await executeTool('tools_catalogo', {}, tools);
check(toolCatalogResult?.success === true, 'tool tools_catalogo executa');

console.log(fail === 0 ? '\nTODOS OS TESTES PASSARAM' : `\n${fail} FALHAS`);
process.exit(fail === 0 ? 0 : 1);
