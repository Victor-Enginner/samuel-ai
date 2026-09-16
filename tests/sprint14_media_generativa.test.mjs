import { runMediaGenerativa } from '../src/tools/native/media_generativa.js';
import { skillFastPath } from '../src/pipeline/skillFastPath.js';

let fail = 0;
const check = (ok, desc) => {
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${desc}`);
  if (!ok) fail++;
};

console.log('🧪 Iniciando testes do Pilar 5 — Mídia Generativa & Multimodal...\n');

// Teste 1: Status do estúdio de mídia
try {
  const res = await runMediaGenerativa({ action: 'status_estudio' });
  check(res.success === true, 'runMediaGenerativa status_estudio executou com sucesso');
  check(typeof res.engines.pollinations === 'string', 'Motor Pollinations ativo');
  check(Array.isArray(res.estilosDisponiveis), 'Estilos artísticos mapeados');
} catch (e) {
  check(false, `Erro no status_estudio: ${e.message}`);
}

// Teste 2: Geração de arte com estilo (cyberpunk)
try {
  const res = await runMediaGenerativa({ action: 'gerar_arte_estilo', descricao: 'robô assistente', estilo: 'cyberpunk' });
  check(res.success === true, 'runMediaGenerativa gerar_arte_estilo executou com sucesso');
  check(typeof res.imageUrl === 'string' && res.imageUrl.startsWith('https://'), `URL de imagem gerada (${res.imageUrl.slice(0, 45)}...)`);
} catch (e) {
  check(false, `Erro no gerar_arte_estilo: ${e.message}`);
}

// Teste 3: Roteamento FastPath para "status do estudio de midia"
try {
  const mockCtx = {
    userMessage: 'status do estudio de midia',
    effectiveMessage: 'status do estudio de midia',
    tools: [],
    voice: 'faber',
    onUpdate: () => {}
  };
  const r = await skillFastPath(mockCtx);
  check(r.stop === true, 'FastPath interceptou consulta de status do estúdio');
  check(r.context.toolsUsed.some(t => t.name === 'media_generativa'), 'Ferramenta media_generativa acionada via FastPath');
} catch (e) {
  check(false, `Erro no FastPath de media_generativa: ${e.message}`);
}

console.log(fail === 0 ? '\n✅ TODOS OS TESTES DE MÍDIA GENERATIVA PASSARAM' : `\n❌ ${fail} FALHAS DETECTADAS`);
process.exit(fail === 0 ? 0 : 1);
