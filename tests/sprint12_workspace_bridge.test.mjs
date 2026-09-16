import { runWorkspaceBridge } from '../src/tools/native/workspace_bridge.js';
import { skillFastPath } from '../src/pipeline/skillFastPath.js';

let fail = 0;
const check = (ok, desc) => {
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${desc}`);
  if (!ok) fail++;
};

console.log('🧪 Iniciando testes do Estágio 12 — IDE & Workspace Bridge...\n');

// Teste 1: Execução da ferramenta workspace_bridge (workspace_info)
try {
  const res = await runWorkspaceBridge({ action: 'workspace_info' });
  check(res.success === true, 'runWorkspaceBridge workspace_info executou com sucesso');
  check(typeof res.root === 'string', 'Caminho raiz do projeto identificado');
  check(typeof res.hasGit === 'boolean', 'Status do repositório Git detectado');
} catch (e) {
  check(false, `Erro na consulta workspace_info: ${e.message}`);
}

// Teste 2: Execução de git_status
try {
  const res = await runWorkspaceBridge({ action: 'git_status' });
  check(res.success === true, 'runWorkspaceBridge git_status executou com sucesso');
  check(typeof res.branch === 'string', `Branch ativo identificado (${res.branch})`);
} catch (e) {
  check(false, `Erro no git_status: ${e.message}`);
}

// Teste 3: Roteamento FastPath para "status do git"
try {
  const mockCtx = {
    userMessage: 'status do git',
    effectiveMessage: 'status do git',
    tools: [],
    voice: 'faber',
    onUpdate: () => {}
  };
  const r = await skillFastPath(mockCtx);
  check(r.stop === true, 'FastPath interceptou comando de status do git');
  check(r.context.toolsUsed.some(t => t.name === 'workspace_bridge'), 'Ferramenta workspace_bridge acionada via FastPath');
} catch (e) {
  check(false, `Erro no FastPath de workspace_bridge: ${e.message}`);
}

console.log(fail === 0 ? '\n✅ TODOS OS TESTES DE IDE & WORKSPACE BRIDGE PASSARAM' : `\n❌ ${fail} FALHAS DETECTADAS`);
process.exit(fail === 0 ? 0 : 1);
