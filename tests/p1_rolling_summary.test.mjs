// Teste P1 — memória de trabalho: janela de mensagens + resumo rolante
import { initMemory, memory, history, sessions, getDb } from '../src/memory/index.js';
import { triggerRollingSummary, getRollingSummary, WORKING_MEMORY_MSGS } from '../src/pipeline/summarize.js';

await initMemory();

const sid = `test_p1_${Date.now()}`;
let fail = 0;
const check = (ok, desc) => { console.log(`${ok ? 'PASS' : 'FAIL'} | ${desc}`); if (!ok) fail++; };

function cleanup() {
  try {
    const db = getDb();
    db.run('DELETE FROM history WHERE session_id LIKE ?', ['test_p1_%']);
    db.run('DELETE FROM sessions WHERE session_id LIKE ?', ['test_p1_%']);
  } catch (e) { console.warn('cleanup falhou:', e.message); }
}

try {
  // ── Caso 1: sessão curta → resumo NÃO dispara ─────────────────────────────
  for (let i = 0; i < 8; i++) history.add(sid, i % 2 ? 'assistant' : 'user', `mensagem curta ${i}`);
  triggerRollingSummary(sid);
  await new Promise(r => setTimeout(r, 1500));
  check(getRollingSummary(sid) === null, 'sessão curta (8 msgs) não gera resumo');

  // ── Caso 2: sessão longa → resumo cobre o que saiu da janela ──────────────
  const db = getDb();
  db.run('DELETE FROM history WHERE session_id = ?', [sid]);

  const oldPart = [
    ['user', 'meu nome é Victor e estou montando um drone com Raspberry Pi'],
    ['assistant', 'Entendido, Victor. Drone com Raspberry Pi anotado.'],
    ['user', 'decidi usar a bateria de 4S de 5000mAh no projeto'],
    ['assistant', 'Boa escolha, a 4S de 5000mAh dá bom tempo de voo.'],
    ['user', 'o controlador de voo vai ser um Pixhawk'],
    ['assistant', 'Pixhawk registrado como controlador de voo do drone.'],
    ['user', 'amanhã preciso comprar as hélices de 10 polegadas'],
    ['assistant', 'Anotado: comprar hélices de 10 polegadas amanhã.'],
  ];
  const recentPart = [];
  for (let i = 0; i < WORKING_MEMORY_MSGS; i++) {
    recentPart.push([i % 2 ? 'assistant' : 'user', `conversa recente número ${i} sobre outros assuntos`]);
  }
  for (const [role, content] of [...oldPart, ...recentPart]) history.add(sid, role, content);

  check(history.count(sid) === oldPart.length + WORKING_MEMORY_MSGS, `count() correto (${history.count(sid)} msgs)`);
  check(memory.getHistory(sid, WORKING_MEMORY_MSGS).length === WORKING_MEMORY_MSGS, `janela verbatim tem ${WORKING_MEMORY_MSGS} msgs`);

  triggerRollingSummary(sid);
  let summary = null;
  for (let i = 0; i < 45 && !summary; i++) {           // até 90s
    await new Promise(r => setTimeout(r, 2000));
    summary = getRollingSummary(sid);
  }
  check(!!summary, `resumo rolante gerado: "${(summary || '').slice(0, 100)}..."`);
  check(Number(sessions.get(sid, 'rolling_upto')) === oldPart.length, `rolling_upto = ${oldPart.length} (msgs fora da janela)`);
  if (summary) {
    const lower = summary.toLowerCase();
    check(/victor|drone|pixhawk|bateria|hélice|helice/.test(lower), 'resumo preserva fatos do começo da conversa');
  }

  // ── Caso 3: sem material novo suficiente → não re-resume ──────────────────
  const before = summary;
  history.add(sid, 'user', 'mais uma mensagem');
  triggerRollingSummary(sid);
  await new Promise(r => setTimeout(r, 1500));
  check(getRollingSummary(sid) === before, 'sem batch novo suficiente, resumo não muda');

} finally {
  cleanup();
}

console.log(fail === 0 ? '\nTODOS OS TESTES PASSARAM' : `\n${fail} FALHAS`);
process.exit(fail === 0 ? 0 : 1);
