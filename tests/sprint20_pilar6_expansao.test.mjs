/**
 * Testes da expansão do Pilar 6 — Auditoria 2026-09-16
 * Valida: cache TTL, geocoding real, cripto, notícias BR, integridade da
 * divisão public_apis (v1) vs public_apis_v2 (Cline).
 */
import { strict as assert } from 'assert';
import { runPublicApis } from '../src/tools/native/public_apis.js';

let fail = 0;
const check = (ok, desc) => {
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${desc}`);
  if (!ok) fail++;
};

console.log('🧪 Pilar 6 — Expansão de APIs Públicas\n');

// Clima com geocoding real: cidade FORA da lista antiga hardcoded
try {
  const r = await runPublicApis({ action: 'clima', cidade: 'Bonito' });
  check(r.success === true, 'clima funciona para cidade fora da lista hardcoded (geocoding real)');
  check(typeof r.temp === 'number', `temperatura obtida para ${r.city} (${r.temp}°C)`);
  // Segunda chamada deve vir do cache
  const r2 = await runPublicApis({ action: 'clima', cidade: 'Bonito' });
  check(r2._cached === true, 'segunda chamada de clima vem do cache TTL');
} catch (e) {
  check(false, `clima/geocoding: ${e.message}`);
}

// Cotação (regressão — API original preservada)
try {
  const r = await runPublicApis({ action: 'cotacao' });
  check(r.success === true && typeof r.rates.USD === 'string', `cotacao segue funcionando (USD R$ ${r.rates?.USD})`);
  const r2 = await runPublicApis({ action: 'cotacao' });
  check(r2._cached === true, 'cotacao usa cache de 60s');
} catch (e) {
  check(false, `cotacao: ${e.message}`);
}

// ip_info via HTTPS
try {
  const r = await runPublicApis({ action: 'ip_info' });
  check(r.success === true && !!r.ip, `ip_info em HTTPS (IP: ${r.ip})`);
} catch (e) {
  check(false, `ip_info: ${e.message}`);
}

// Notícias BR (G1)
try {
  const r = await runPublicApis({ action: 'noticias_br' });
  check(r.success === true && Array.isArray(r.stories) && r.stories.length > 0, `noticias_br retorna manchetes (${r.stories?.length})`);
} catch (e) {
  check(false, `noticias_br: ${e.message}`);
}

// Cripto (CoinGecko)
try {
  const r = await runPublicApis({ action: 'cripto', moeda: 'ethereum' });
  check(r.success === true && typeof r.priceBRL === 'number', `cripto ethereum: R$ ${r.priceBRL}`);
} catch (e) {
  check(false, `cripto: ${e.message}`);
}

// Ações removidas devem informar ação desconhecida (viveram na v2)
const dup = await runPublicApis({ action: 'cep', termo: '01310930' });
check(dup.success === false, 'ações movidas para v2 não respondem na v1 (sem duplicação)');

// Fast-path original segue interceptando
try {
  const { skillFastPath } = await import('../src/pipeline/skillFastPath.js');
  const mockCtx = {
    userMessage: 'qual a cotação do dolar',
    effectiveMessage: 'qual a cotação do dolar',
    tools: [], voice: 'faber', onUpdate: () => {}
  };
  const r = await skillFastPath(mockCtx);
  check(r.stop === true && r.context?.toolsUsed?.some(t => t.name === 'public_apis'), 'fast-path de cotação segue ativo');
} catch (e) {
  check(false, `fast-path cotação: ${e.message}`);
}

console.log(fail === 0 ? '\n✅ PILAR 6: TODOS OS TESTES PASSARAM' : `\n❌ ${fail} FALHAS NO PILAR 6`);
process.exit(fail === 0 ? 0 : 1);
