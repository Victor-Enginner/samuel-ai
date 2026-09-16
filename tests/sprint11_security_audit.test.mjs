import { runSecurityAudit } from '../src/tools/native/security_audit.js';
import { skillFastPath } from '../src/pipeline/skillFastPath.js';

let fail = 0;
const check = (ok, desc) => {
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${desc}`);
  if (!ok) fail++;
};

console.log('🧪 Iniciando testes do Estágio 11 — DevSecOps & Security Audit...\n');

// Teste 1: Execução direta da ferramenta security_audit (full_audit)
try {
  const res = await runSecurityAudit({ action: 'full_audit' });
  check(res.success === true, 'runSecurityAudit executou com sucesso');
  check(typeof res.score === 'number' && res.score >= 0 && res.score <= 100, `Score de segurança calculado (${res.score}/100)`);
  check(Array.isArray(res.report.secrets), 'Relatório de segredos gerado');
  check(Array.isArray(res.report.sast), 'Relatório SAST gerado');
} catch (e) {
  check(false, `Erro na auditoria direta: ${e.message}`);
}

// Teste 2: Roteamento FastPath para "auditar segurança do projeto"
try {
  const mockCtx = {
    userMessage: 'auditar segurança do projeto',
    effectiveMessage: 'auditar segurança do projeto',
    tools: [],
    voice: 'faber',
    onUpdate: () => {}
  };
  const r = await skillFastPath(mockCtx);
  check(r.stop === true, 'FastPath interceptou comando de auditoria de segurança');
  check(r.context.toolsUsed.some(t => t.name === 'security_audit'), 'Ferramenta security_audit acionada via FastPath');
} catch (e) {
  check(false, `Erro no FastPath de segurança: ${e.message}`);
}

console.log(fail === 0 ? '\n✅ TODOS OS TESTES DE SEGURANÇA PASSARAM' : `\n❌ ${fail} FALHAS DETECTADAS`);
process.exit(fail === 0 ? 0 : 1);
