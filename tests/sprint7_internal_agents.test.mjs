// Sprint 7 - especialistas internos do Samuel
import { loadEnv } from '../src/utils/env.js';
import { initMemory } from '../src/memory/index.js';
import { loadTools } from '../src/tools/loader.js';
import { executeTool } from '../src/tools/executor.js';
import {
  listInternalSpecialists,
  runInternalSpecialist,
  runInternalWorkflow,
} from '../src/system/internalAgents.js';

loadEnv();
await initMemory();

let fail = 0;
const check = (ok, desc) => {
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${desc}`);
  if (!ok) fail++;
};

const specialists = listInternalSpecialists();
check(specialists.length === 6, 'lista os 6 especialistas internos');
check(specialists.some(s => s.name === 'pesquisador'), 'inclui pesquisador');
check(specialists.some(s => s.name === 'publicador'), 'inclui publicador');

const input = {
  tema: 'tecnologias misteriosas no fundo do oceano',
  nicho: 'tecnologia e misterio',
  plataforma: 'shorts',
  duracao_segundos: 75,
  estilo: 'documentario tenso',
};

const workflow = runInternalWorkflow(input);
check(workflow.ok === true, 'workflow retorna ok');
check(workflow.specialists.length === 6, 'workflow roda todos os especialistas');
check(workflow.specialists[0].specialist.name === 'pesquisador', 'ordem comeca no pesquisador');
check(workflow.specialists.at(-1).specialist.name === 'publicador', 'ordem termina no publicador');

const visual = runInternalSpecialist('diretor_visual', input);
check(visual?.result?.prompts?.length >= 3, 'diretor visual gera prompts');

const reviewer = runInternalSpecialist('revisor', input);
check(reviewer?.result?.checklist?.some(x => /gancho/i.test(x)), 'revisor gera checklist de qualidade');

const tools = await loadTools();
const listResult = await executeTool('agentes_especialistas', { acao: 'listar' }, tools);
check(listResult?.success === true, 'tool lista especialistas');

const toolResult = await executeTool('agentes_especialistas', {
  acao: 'executar',
  ...input,
}, tools);
check(toolResult?.success === true, 'tool executa workflow');
check(toolResult?.workflow?.specialists?.length === 6, 'tool retorna workflow completo');
check(/tecnologias misteriosas/i.test(toolResult.workflow.tema), 'tool preserva tema');

console.log(fail === 0 ? '\nTODOS OS TESTES PASSARAM' : `\n${fail} FALHAS`);
process.exit(fail === 0 ? 0 : 1);
