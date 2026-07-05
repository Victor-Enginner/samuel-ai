// Teste P0 — fast-paths não podem sequestrar mensagens com conteúdo
import { initMemory } from '../src/memory/index.js';
import { arbiter } from '../src/pipeline/arbiter.js';
import { reflex } from '../src/pipeline/reflex.js';

await initMemory();

const CASES = [
  // [mensagem, esperaReflexResponder, descrição]
  ['oi', true, 'saudação pura → reflex responde'],
  ['Oi!', true, 'saudação com pontuação → reflex responde'],
  ['oi samuel', true, 'saudação com vocativo → reflex responde'],
  ['Oi, você lembra do que falamos ontem sobre o projeto?', false, 'saudação + pergunta → vai pro LLM'],
  ['bom dia', true, 'bom dia puro → reflex'],
  ['bom dia, abre o spotify', false, 'bom dia + comando → vai pro pipeline'],
  ['que horas são?', true, 'hora local → reflex'],
  ['que horas são em tóquio?', false, 'hora de outro lugar → vai pro LLM'],
  ['obrigado!', true, 'agradecimento puro → reflex'],
  ['obrigado, mas e aquele arquivo que pedi?', false, 'agradecimento + pergunta → vai pro LLM'],
  ['quem é você?', true, 'identidade → reflex'],
  ['ei, faz aquilo de novo', false, '"ei" como prefixo → vai pro pipeline'],
  ['adiciona o youtube ao modo de trabalho', false, 'adicionar site modo trabalho → vai pro pipeline / fastpath'],
  ['modo de trabalho', false, 'ativar modo trabalho → vai pro pipeline / fastpath'],
  ['Você adiciona sites sozinho ao modo de trabalho?', true, 'pergunta conceitual modo trabalho → reflex responde'],
];

let fail = 0;
for (const [msg, expectReflex, desc] of CASES) {
  const ctx = { userMessage: msg, isSimple: false, onUpdate: () => {} };
  const a = await arbiter(ctx);
  Object.assign(ctx, a.context);
  const r = await reflex(ctx);
  const reflexAnswered = r?.stop === true;
  const ok = reflexAnswered === expectReflex;
  if (!ok) fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'} | "${msg}" → reflex=${reflexAnswered} (esperado ${expectReflex}) regexSimple=${ctx.regexSimple} | ${desc}`);
  if (reflexAnswered) console.log(`       resposta: ${r.response.slice(0, 70)}`);
}
console.log(fail === 0 ? '\nTODOS OS TESTES PASSARAM' : `\n${fail} FALHAS`);
process.exit(fail === 0 ? 0 : 1);
