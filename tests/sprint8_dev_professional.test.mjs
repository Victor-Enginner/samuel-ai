// Sprint 8 - desenvolvedor profissional dentro do Samuel
import { existsSync, mkdtempSync, mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import os from 'os';
import { loadEnv } from '../src/utils/env.js';
import { initMemory } from '../src/memory/index.js';
import { loadTools } from '../src/tools/loader.js';
import { executeTool } from '../src/tools/executor.js';
import { analyzeDevProject } from '../src/system/devProject.js';
import { getToolRisk } from '../src/tools/catalog.js';

loadEnv();
await initMemory();

const tmp = mkdtempSync(join(os.tmpdir(), 'samuel-dev-project-'));
mkdirSync(join(tmp, 'src'), { recursive: true });
mkdirSync(join(tmp, 'tests'), { recursive: true });
writeFileSync(join(tmp, 'package.json'), JSON.stringify({
  type: 'module',
  scripts: {
    test: 'node tests/example.test.mjs',
    lint: 'echo lint',
  },
  dependencies: { vite: '^1.0.0', react: '^18.0.0' },
}, null, 2));
writeFileSync(join(tmp, 'src', 'app.js'), 'export const ok = true;\n');
writeFileSync(join(tmp, 'tests', 'example.test.mjs'), 'console.log("ok");\n');
writeFileSync(join(tmp, 'src', 'large.js'), `export const text = "${'x'.repeat(7000)}";\n`);

const tools = await loadTools();
let fail = 0;
const check = (ok, desc) => {
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${desc}`);
  if (!ok) fail++;
};

check(existsSync(tmp), 'fixture criada');

const report = await analyzeDevProject({ pasta: tmp });
check(report.ok === true, 'analise direta retorna ok');
check(report.stack.node === true, 'detecta Node');
check(report.stack.frontend === true, 'detecta frontend');
check(report.stack.framework === 'vite', 'detecta Vite');
check(report.tests.some(t => t.includes('example.test.mjs')), 'detecta testes');
check(report.largeTextFiles.some(f => f.path.includes('large.js')), 'detecta arquivo grande');
check(report.validationCommands.includes('npm test'), 'sugere npm test');
check(report.validationCommands.includes('npm run lint'), 'sugere npm run lint');

const toolResult = await executeTool('dev_projeto_analisar', { pasta: tmp }, tools);
check(toolResult?.success === true, 'tool dev_projeto_analisar executa');
check(toolResult?.validationCommands?.includes('npm test'), 'tool retorna validacoes');

check(getToolRisk('codar', { modo: 'planejar' }) === 'safe', 'codar planejar e seguro');
check(getToolRisk('codar', { modo: 'editar' }) === 'sensitive', 'codar editar e sensivel');
check(getToolRisk('codar', { modo: 'completo' }) === 'dangerous', 'codar completo e perigoso');

console.log(fail === 0 ? '\nTODOS OS TESTES PASSARAM' : `\n${fail} FALHAS`);
process.exit(fail === 0 ? 0 : 1);
