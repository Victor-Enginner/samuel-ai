/**
 * npm run llm:sync — audita os provedores gratuitos: lista o que morreu no catálogo, mostra a cota usada hoje e a capacidade esperada.
 * Somente leitura (consulta listas públicas). Nunca imprime chaves.
 */
import tool from '../src/tools/native/llm_provedores.js';

const s = await tool.execute({ action: 'status' });
const c = await tool.execute({ action: 'sincronizar' });
const k = await tool.execute({ action: 'capacidade' });

console.log('── chaves ──');
for (const [n, v] of Object.entries(s.chaves)) console.log(`  ${n.padEnd(12)} ${v ? 'configurada' : 'ausente'}`);
console.log('\n── cota gratuita hoje ──');
for (const [g, v] of Object.entries(s.cota_gratuita_hoje)) console.log(`  ${g.padEnd(16)} ${v.usados_hoje}/${v.limite_dia} no dia · ${v.ultimo_minuto}/${v.limite_minuto} no último minuto`);
console.log('\n── catálogo vivo ──');
console.log('  OpenRouter grátis vivos:', c.resumo.openrouter_gratuitos_vivos, '| configurados mortos:', c.openrouter?.configurados_mortos.map((m) => m.model).join(', ') || 'nenhum');
console.log('  NVIDIA NIM listados:', c.resumo.nvidia_modelos_listados, '| configurados mortos:', c.nvidia?.configurados_mortos.map((m) => m.model).join(', ') || 'nenhum');
console.log('  TokenRouter grátis:', (c.resumo.tokenrouter_gratis || []).join(', ') || 'nenhum');
if (c.erros?.length) console.log('  erros:', c.erros.join(' | '));
console.log('\n── capacidade estimada (referência) ──');
console.log(JSON.stringify(k, null, 2));
if (s.falta_configurar.length) { console.log('\n── falta configurar ──'); s.falta_configurar.forEach((f) => console.log('  •', f)); }
process.exit(0);
