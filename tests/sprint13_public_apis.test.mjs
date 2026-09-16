import { runPublicApis } from '../src/tools/native/public_apis.js';
import { skillFastPath } from '../src/pipeline/skillFastPath.js';

let fail = 0;
const check = (ok, desc) => {
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${desc}`);
  if (!ok) fail++;
};

console.log('🧪 Iniciando testes do Pilar 6 — Expansão de APIs Públicas Gratuitas...\n');

// Teste 1: Cotações em tempo real (AwesomeAPI)
try {
  const res = await runPublicApis({ action: 'cotacao' });
  check(res.success === true, 'runPublicApis cotacao executou com sucesso');
  check(typeof res.rates.USD === 'string', `Cotação USD/BRL obtida (R$ ${res.rates.USD})`);
  check(typeof res.rates.EUR === 'string', `Cotação EUR/BRL obtida (R$ ${res.rates.EUR})`);
  check(typeof res.rates.BTC === 'string', `Cotação BTC/BRL obtida (R$ ${res.rates.BTC})`);
} catch (e) {
  check(false, `Erro na consulta de cotação: ${e.message}`);
}

// Teste 2: Previsão do tempo (Open-Meteo)
try {
  const res = await runPublicApis({ action: 'clima', cidade: 'Sao Paulo' });
  check(res.success === true, 'runPublicApis clima executou com sucesso');
  check(typeof res.temp === 'number', `Temperatura obtida para ${res.city} (${res.temp}°C)`);
} catch (e) {
  check(false, `Erro na consulta de clima: ${e.message}`);
}

// Teste 3: Roteamento FastPath para "qual a cotação do dolar"
try {
  const mockCtx = {
    userMessage: 'qual a cotação do dolar',
    effectiveMessage: 'qual a cotação do dolar',
    tools: [],
    voice: 'faber',
    onUpdate: () => {}
  };
  const r = await skillFastPath(mockCtx);
  check(r.stop === true, 'FastPath interceptou consulta de cotação');
  check(r.context.toolsUsed.some(t => t.name === 'public_apis'), 'Ferramenta public_apis acionada via FastPath');
} catch (e) {
  check(false, `Erro no FastPath de public_apis: ${e.message}`);
}

console.log(fail === 0 ? '\n✅ TODOS OS TESTES DE APIS PÚBLICAS PASSARAM' : `\n❌ ${fail} FALHAS DETECTADAS`);
process.exit(fail === 0 ? 0 : 1);
