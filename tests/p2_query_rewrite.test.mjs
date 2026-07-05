// Teste P2 — query rewriting de follow-ups
import { isFollowUp, queryRewrite } from '../src/pipeline/queryRewrite.js';

let fail = 0;
const check = (ok, desc) => { console.log(`${ok ? 'PASS' : 'FAIL'} | ${desc}`); if (!ok) fail++; };

// ── Detector (sem LLM) ────────────────────────────────────────────────────────
const POSITIVE = [
  'abre ele de novo', 'agora fecha', 'e no youtube?', 'faz isso de novo',
  'fecha ela', 'e de cpu?', 'mas abre em janela separada', 'pesquisa isso lá',
];
const NEGATIVE = [
  'abre o spotify',                       // autocontida
  'sim',                                  // confirmação — gate próprio
  'não, cancela',                         // negação — gate próprio
  'pode confirmar',                       // confirmação
  'oi', 'e aí', 'bom dia samuel',         // saudações
  'que horas são?',                       // autocontida simples
  'cria uma skill para monitorar o uso de memória do chrome a cada cinco minutos e me avisar quando passar de oitenta por cento', // longa
];
for (const m of POSITIVE) check(isFollowUp(m) === true,  `follow-up detectado: "${m}"`);
for (const m of NEGATIVE) check(isFollowUp(m) === false, `não é follow-up: "${m}"`);

// ── Estágio: condições de skip (sem LLM) ─────────────────────────────────────
const noHistory = await queryRewrite({ userMessage: 'abre ele de novo', history: [] });
check(!noHistory.context, 'sem histórico → não reescreve');

const repeat = await queryRewrite({ userMessage: 'faz de novo, igual da última vez', history: [{ role: 'user', content: 'x' }], isRepeatRequest: true });
check(!repeat.context, 'isRepeatRequest → mecanismo próprio, não reescreve');

// ── Reescrita real (LLM via router) ──────────────────────────────────────────
const history = [
  { role: 'user', content: 'abre o spotify' },
  { role: 'assistant', content: 'Spotify aberto, senhor.' },
];

const r1 = await queryRewrite({ userMessage: 'fecha ele', history });
const eff1 = r1?.context?.effectiveMessage || '';
check(/spotify/i.test(eff1), `"fecha ele" → "${eff1}" (resolve para spotify)`);
check(/fecha/i.test(eff1) && !/abre/i.test(eff1.replace(/spotify/i, '')), 'intenção preservada (fechar, não abrir)');

const history2 = [
  { role: 'user', content: 'quanto de ram estou usando?' },
  { role: 'assistant', content: 'Você está usando 9 GB de RAM, senhor.' },
];
const r2 = await queryRewrite({ userMessage: 'e de cpu?', history: history2 });
const eff2 = r2?.context?.effectiveMessage || '';
check(/cpu/i.test(eff2) && eff2.length > 'e de cpu?'.length, `"e de cpu?" → "${eff2}" (expandida)`);

console.log(fail === 0 ? '\nTODOS OS TESTES PASSARAM' : `\n${fail} FALHAS`);
process.exit(fail === 0 ? 0 : 1);
