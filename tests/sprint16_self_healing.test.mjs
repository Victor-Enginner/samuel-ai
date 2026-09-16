import autoDiagTool from '../src/tools/native/auto_diagnostico_healing.js';
import { autoRepairArgs } from '../src/tools/selfHealing.js';
import { executeTool } from '../src/tools/executor.js';
import { skillFastPath } from '../src/pipeline/skillFastPath.js';

let fail = 0;
const check = (ok, desc) => {
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${desc}`);
  if (!ok) fail++;
};

console.log('🧪 Iniciando testes do Estágio 16 — Self-Correction & Self-Healing Loop...\n');

// Teste 1: Auto-reparo de argumentos mal formatados
try {
  const dummyTool = {
    name: 'dummy_test_tool',
    parameters: {
      type: 'object',
      properties: {
        urls: { type: 'array' },
        timeout: { type: 'integer' },
        enabled: { type: 'boolean' },
        mode: { type: 'string', enum: ['rapido', 'profundo'] },
        path: { type: 'string' }
      },
      required: ['urls', 'mode']
    }
  };

  const malformed = {
    urls: 'http://site1.com, http://site2.com',
    timeout: '5000',
    enabled: 'sim',
    mode: 'RAPIDO',
    path: 'C:\\Users\\User\\\\Desktop\\file.txt'
  };

  const repaired = autoRepairArgs(dummyTool, malformed);
  check(Array.isArray(repaired.urls) && repaired.urls.length === 2, 'Auto-reparo: String convertida para Array');
  check(repaired.timeout === 5000 && typeof repaired.timeout === 'number', 'Auto-reparo: String numérica para Integer');
  check(repaired.enabled === true, 'Auto-reparo: String "sim" para Booleano true');
  check(repaired.mode === 'rapido', 'Auto-reparo: Normalização de Enum case-insensitive');
  check(!repaired.path.includes('\\\\'), 'Auto-reparo: Normalização de caminhos e barras');
} catch (e) {
  check(false, `Erro no auto-reparo: ${e.message}`);
}

// Teste 2: Execução da ferramenta nativa auto_diagnostico_healing
try {
  const resSaude = await autoDiagTool.execute({ action: 'status_saude' });
  check(resSaude.success === true, 'auto_diagnostico_healing (status_saude) executou com sucesso');
  check(typeof resSaude.score === 'number' && resSaude.score > 0, `Score de saúde do sistema computado: ${resSaude.score}/100`);

  const resReparar = await autoDiagTool.execute({ action: 'reparar_sistema' });
  check(resReparar.success === true, 'auto_diagnostico_healing (reparar_sistema) executou');
} catch (e) {
  check(false, `Erro na execução do diagnóstico: ${e.message}`);
}

// Teste 3: Roteamento Fast-Path para "saúde do sistema" e "reparar sistema"
try {
  const mockCtx = {
    userMessage: 'saúde do sistema',
    effectiveMessage: 'saúde do sistema',
    tools: [],
    voice: 'faber',
    onUpdate: () => {}
  };
  const r = await skillFastPath(mockCtx);
  check(r.stop === true, 'FastPath interceptou comando de saúde do sistema');
  check(r.context.toolsUsed.some(t => t.name === 'auto_diagnostico_healing'), 'Ferramenta auto_diagnostico_healing acionada');
} catch (e) {
  check(false, `Erro no FastPath de self-healing: ${e.message}`);
}

// Teste 4: Execução de tool via executor com auto-reparo transparente
try {
  const toolsList = [autoDiagTool];
  // Passa action em maiúsculas (violaria enum estrito sem auto-reparo)
  const execResult = await executeTool('auto_diagnostico_healing', { action: 'STATUS_SAUDE' }, toolsList);
  check(execResult && execResult.success === true, 'executeTool recuperou e executou tool com argumento reparado');
} catch (e) {
  check(false, `Erro no executeTool com auto-reparo: ${e.message}`);
}

console.log(fail === 0 ? '\n✅ TODOS OS TESTES DE SELF-HEALING & AUTO-CORRECTION PASSARAM' : `\n❌ ${fail} FALHAS DETECTADAS`);
process.exit(fail === 0 ? 0 : 1);
