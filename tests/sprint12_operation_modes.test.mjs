// Sprint 12 - modos de operação do Samuel OS
import { loadEnv } from '../src/utils/env.js';
import { initMemory } from '../src/memory/index.js';
import { loadTools } from '../src/tools/loader.js';
import { executeTool } from '../src/tools/executor.js';
import { skillFastPath } from '../src/pipeline/skillFastPath.js';
import {
  buildModeContext,
  clearSessionMode,
  filterToolsForMode,
  getMode,
  getSessionMode,
  listModes,
  setSessionMode,
} from '../src/system/operationModes.js';

loadEnv();
await initMemory();

let fail = 0;
const check = (ok, desc) => {
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${desc}`);
  if (!ok) fail++;
};

const sessionId = `s_sprint12_${Date.now()}`;
const modes = listModes();
check(modes.length >= 7, 'lista modos principais');
check(modes.some(m => m.id === 'canal_dark'), 'inclui modo canal_dark');
check(modes.some(m => m.id === 'desenvolvedor'), 'inclui modo desenvolvedor');

check(getSessionMode(sessionId).id === 'chat', 'sessao começa em modo chat');
const dark = setSessionMode(sessionId, 'canal_dark');
check(dark?.id === 'canal_dark', 'ativa modo canal_dark por sessão');
check(getSessionMode(sessionId).id === 'canal_dark', 'recupera modo ativo por sessão');
check(buildModeContext(dark).includes('Modo ativo'), 'gera contexto de modo para prompt');

const sampleTools = [
  { name: 'canal_dark_gerar_ideias' },
  { name: 'codar' },
  { name: 'modo_operacao' },
];
const filtered = filterToolsForMode(sampleTools, dark).map(t => t.name);
check(filtered.includes('canal_dark_gerar_ideias'), 'modo canal_dark permite tool de produção');
check(filtered.includes('modo_operacao'), 'modo canal_dark mantém troca de modo disponível');
check(!filtered.includes('codar'), 'modo canal_dark filtra codar');

clearSessionMode(sessionId);
check(getSessionMode(sessionId).id === 'chat', 'limpa modo e volta ao chat');

const tools = await loadTools();
const toolResult = await executeTool('modo_operacao', {
  acao: 'ativar',
  modo: 'diagnostico',
  session_id: sessionId,
}, tools);
check(toolResult?.success === true, 'tool modo_operacao ativa modo');
check(getSessionMode(sessionId).id === 'diagnostico', 'tool altera modo da sessão');

const statusResult = await executeTool('modo_operacao', {
  acao: 'status',
  session_id: sessionId,
}, tools);
check(statusResult?.success === true, 'tool modo_operacao retorna status');
check(statusResult?.active?.id === 'diagnostico', 'status mostra modo ativo');

const fastCtx = {
  sessionId,
  userMessage: 'entrar no modo desenvolvedor',
  effectiveMessage: 'entrar no modo desenvolvedor',
  voice: 'samuel',
  tools,
  onUpdate: () => {},
};
const fast = await skillFastPath(fastCtx);
check(fast?.stop === true, 'fast path reconhece comando de modo');
check(getSessionMode(sessionId).id === 'desenvolvedor', 'fast path ativa modo desenvolvedor');
check(/Modo desenvolvedor ativado/i.test(fast.response), 'fast path responde modo ativado');

const invalid = getMode('inexistente');
check(invalid === null, 'modo inválido retorna null');

clearSessionMode(sessionId);

console.log(fail === 0 ? '\nTODOS OS TESTES PASSARAM' : `\n${fail} FALHAS`);
process.exit(fail === 0 ? 0 : 1);
