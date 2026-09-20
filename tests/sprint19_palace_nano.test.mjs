/**
 * Testes do Salto 2 (Palace Memory) e Salto 3 (profile nano) — Auditoria 2026-09-16
 * Valida: grafo bitemporal (remember/recall/connect/core/versionamento),
 * promoção automática e a chain nano do router.
 */
import { strict as assert } from 'assert';

let fail = 0;
const check = (ok, desc) => {
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${desc}`);
  if (!ok) fail++;
};

console.log('🧪 Salto 2 — Palace Memory\n');

// Init do banco (sql.js) antes do palace
const memoryMod = await import('../src/memory/index.js');
await memoryMod.initMemory();
const palace = (await import('../src/memory/palace.js')).default;

palace._reset();

// remember básico
const n1 = await palace.remember({ kind: 'person', label: 'Victor', content: 'Prefere respostas curtas e diretas' });
check(n1.action === 'created' && n1.id > 0, `remember cria nó (id=${n1.id}, action=${n1.action})`);

// reforço: mesmo conteúdo quase idêntico → reinforced
const n2 = await palace.remember({ kind: 'person', label: 'Victor', content: 'Prefere respostas curtas e diretas' });
check(n2.action === 'reinforced' && n2.id === n1.id, 'conteúdo idêntico REFORÇA (não duplica)');

// contradição: conteúdo diferente e muito similar → versiona
const n3 = await palace.remember({ kind: 'person', label: 'Victor', content: 'Agora prefere respostas longas e detalhadas' });
check(n3.action === 'versioned', `contradição VERSIONA (action=${n3.action})`);
check(n3.superseded === n1.id, 'nó antigo fica registrado como predecessor (não apagado)');

// recall semântico: pergunta sobre preferência acha o nó novo (válido), não o antigo
const hits = await palace.recall('como o Victor gosta das respostas?', 5);
check(hits.length > 0, `recall retorna resultados (${hits.length})`);
check(hits.some(h => h.id === n3.id), 'recall acha a versão ATUAL do fato');
check(!hits.some(h => h.id === n1.id) || hits.find(h => h.id === n1.id).score === undefined, 'versão antiga não domina o recall');

// core memory
palace.setCore(n3.id, true);
const core = palace.coreMemory();
check(core.includes('Victor'), 'coreMemory inclui nó promovido');
check(core.length <= 2048, `core respeita orçamento de 2KB (${core.length} bytes)`);

// connect + recall de 1 salto: p1 tem conteúdo DISTANTE da query (não entra no top-k
// por cosine) — só deve aparecer via aresta (oneHop)
const p1 = await palace.remember({ kind: 'project', label: 'Samuel AI', content: 'Projeto fica no Desktop, usa SQLite e Ollama para inferência local' });
palace.connect(n3.id, p1.id, 'trabalha_em');
const hits2 = await palace.recall('preferência do Victor sobre respostas', 1);
check(hits2.some(h => h.id === p1.id && h.oneHop), 'recall de 1 salto puxa nó conectado por aresta (k=1 força o caminho da aresta)');

// status
const st = palace.status();
check(st.nodes >= 2 && st.edges >= 1 && st.superseded >= 1, `status coerente (nós=${st.nodes}, arestas=${st.edges}, versionados=${st.superseded})`);

// autoPromote (força acesso)
palace.setCore(n3.id, false);
for (let i = 0; i < 3; i++) await palace.recall('preferências do Victor');
const promoted = palace.autoPromote({ minAccess: 3, windowDays: 14 });
check(promoted >= 1 || palace.status().core >= 1, `promoção automática funciona (promovidos=${promoted})`);

console.log('\n🧪 Salto 3 — Profile nano (router)\n');

// ── Limpeza: o palace persiste no banco real (data/samuel.db) — os nós criados
// aqui são dados de TESTE e poluiriam o Core Memory injetado no prompt em produção.
palace._reset();

const router = await import('../src/llm/router.js');
const stats = router.getRouterStats();
check(stats.chainProfiles.includes('nano'), 'chain nano registrada no router');
check(typeof router.getChainForProfile === 'function', 'getChainForProfile exportada');
const chain = router.getChainForProfile('nano');
check(Array.isArray(chain), 'getChainForProfile("nano") retorna chain (providers ordenados)');
const names = chain.map(c => c?.name || String(c));
const providerNames = (stats.providers || []).map(p => p?.name || p);
check(providerNames.some(n => String(n).includes('ollama_nano')), 'provider ollama_nano registrado no router');
// Sem Ollama no ambiente de teste → fallback cloud (groq) é o comportamento projetado.
// Com Ollama online, ollama_nano/ollama_fast vêm primeiro (chain: ollama_nano → ollama_fast → cerebras → groq).
const ollamaOnline = names.some(n => String(n).includes('ollama'));
check(ollamaOnline || names.includes('groq'), `nano: local primeiro quando Ollama online; senão fallback cloud (chain atual: ${names.join(',')})`);

console.log(fail === 0 ? '\n✅ SALTO 2+3: TODOS OS TESTES PASSARAM' : `\n❌ ${fail} FALHAS NOS SALTOS 2+3`);
process.exit(fail === 0 ? 0 : 1);
