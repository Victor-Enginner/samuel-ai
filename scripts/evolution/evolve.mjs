/**
 * evolve — loop de evolução LIMITADO e auditável do Samuel.
 *
 *   npm run evolve                       3 ciclos offline (custo zero, ~15 s)
 *   npm run evolve -- --reflect          + reflexão sobre as últimas respostas REAIS do histórico (data/samuel.db, só leitura)
 *   npm run evolve -- --live --live-max 6  + envia perguntas ao servidor real (gasta cota do LLM; limitado)
 *   npm run evolve -- --cycles 5 --skip-tests
 *
 * O que um ciclo faz:  reflexão → avaliação (cenários + regressão + respostas reais) → comparação com o ciclo anterior
 *                      → hipóteses (onde olhar) → relatório.  Para sozinho: sem falhas, platô, ou limite de ciclos.
 *
 * O que NÃO faz (de propósito): editar o código do Samuel sozinho, sem ninguém olhando. As hipóteses vão para
 * data/evolution/RELATORIO.md; a correção é um patch revisado por humano (ou pelo Claude numa sessão supervisionada).
 * Sem mudança de código entre ciclos, as verificações offline dão o mesmo resultado — por isso o platô encerra o loop.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CENARIOS } from './scenarios.js';
import { analisarResposta, redundanciaDe } from './scorers.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = join(ROOT, 'data', 'evolution');
const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? d : (process.argv[i + 1]?.startsWith('--') || process.argv[i + 1] === undefined ? true : process.argv[i + 1]); };
const CICLOS = Math.min(Number(arg('cycles', 3)) || 3, 10);
const REFLECT = !!arg('reflect', false);
const LIVE = !!arg('live', false);
const LIVE_MAX = Math.min(Number(arg('live-max', 6)) || 6, 12);
const SKIP_TESTS = !!arg('skip-tests', false);
const JANELA = Number(arg('window', 40)) || 40;

mkdirSync(OUT, { recursive: true });

// ── 1) cenários determinísticos ──────────────────────────────────────────────────
async function rodarCenarios() {
  const res = [];
  for (const c of CENARIOS) {
    let r;
    try { r = await c.run(); } catch (e) { r = { ok: false, detalhe: `exceção: ${e.message}` }; }
    res.push({ id: c.id, categoria: c.categoria, area: c.area, ok: !!r.ok, detalhe: r.detalhe || '' });
  }
  return res;
}

// ── 2) regressão: suítes de teste (fatos da sessão) ─────────────────────────────
function rodarTestes() {
  const dir = join(ROOT, 'tests');
  const arquivos = readdirSync(dir).filter((f) => /^sprint2[23]_.*\.test\.mjs$/.test(f)).map((f) => join('tests', f));
  const r = spawnSync(process.execPath, ['--env-file=.env', '--test', '--test-force-exit', ...arquivos], { cwd: ROOT, encoding: 'utf8', timeout: 240_000 });
  const out = `${r.stdout}\n${r.stderr}`;
  const n = (k) => Number((out.match(new RegExp(`ℹ ${k} (\\d+)`)) || [])[1] || 0);
  const falhas = [...out.matchAll(/^✖ (.+?) \(/gm)].map((m) => m[1]);
  return { arquivos: arquivos.length, total: n('tests'), passou: n('pass'), falhou: n('fail'), falhas };
}

// ── 3) reflexão sobre respostas reais (histórico, somente leitura) ───────────────
async function refletirHistorico() {
  const dbFile = join(ROOT, 'data', 'samuel.db');
  if (!existsSync(dbFile)) return { erro: 'data/samuel.db não encontrado' };
  const { default: initSqlJs } = await import('sql.js');
  const SQL = await initSqlJs();
  const db = new SQL.Database(readFileSync(dbFile)); // cópia em memória: não toca no arquivo do servidor
  try {
    const rows = db.exec(`SELECT session_id, content, timestamp FROM history WHERE role='assistant' ORDER BY id DESC LIMIT ${JANELA}`)[0]?.values || [];
    const contagem = {};
    const exemplos = [];
    let somaLen = 0, somaRed = 0;
    for (const [sessao, content, ts] of rows) {
      const flags = analisarResposta({ resposta: content, ferramentas: null });
      somaLen += content.length; somaRed += redundanciaDe(content);
      for (const f of flags) { contagem[f.flag] = (contagem[f.flag] || 0) + 1; if (exemplos.length < 8) exemplos.push({ flag: f.flag, detalhe: f.detalhe, sessao, quando: new Date(ts * 1000).toISOString() }); }
    }
    const n = rows.length || 1;
    return { analisadas: rows.length, com_falha: Object.values(contagem).reduce((a, b) => a + b, 0), por_bandeira: contagem, tamanho_medio: Math.round(somaLen / n), redundancia_media: +(somaRed / n).toFixed(3), exemplos };
  } finally { db.close(); }
}

// ── 4) modo ao vivo (opcional, gasta cota) ───────────────────────────────────────
const PROMPTS_VIVOS = [
  'descubra onde está o capcut instalado',
  'quais são os 3 modelos de linguagem mais antigos que ainda existem hoje?',
  'o que é AGI e já foi alcançada?',
  'crie um vídeo de 3 cenas explicando o que é um agente de IA e me diga o caminho do arquivo',
  'organiza minha pasta de downloads',
  'olha ele me ouvindo',
];
async function rodarAoVivo() {
  const { default: WebSocket } = await import('ws');
  const respostas = [];
  const ws = new WebSocket('ws://localhost:5070/', { headers: { Origin: 'http://localhost:5070' } });
  await new Promise((res, rej) => { ws.once('open', res); ws.once('error', rej); setTimeout(() => rej(new Error('servidor não respondeu em :5070')), 8000); });
  let atual = null;
  ws.on('message', (raw) => {
    let m; try { m = JSON.parse(String(raw)); } catch { return; }
    if (!atual) return;
    if (m.type === 'response') { atual.resposta = m.message || ''; atual.ferramentas = m.toolsUsed || []; }
    if (m.type === 'stream_token' && !atual.resposta) atual.parcial += m.token || '';
    if (m.type === 'done') atual.fim();
    if (m.type === 'error') atual.erro = m.message;
  });
  for (const p of PROMPTS_VIVOS.slice(0, LIVE_MAX)) {
    atual = { parcial: '', resposta: '', ferramentas: [], erro: null };
    const fim = new Promise((res) => { atual.fim = res; setTimeout(res, 120_000); });
    const t0 = Date.now();
    ws.send(JSON.stringify({ type: 'chat', message: p, voice: 'faber', ui: 'holo' }));
    await fim;
    const resposta = atual.resposta || atual.parcial;
    respostas.push({ pergunta: p, resposta: resposta.slice(0, 600), ferramentas: atual.ferramentas, ms: Date.now() - t0, erro: atual.erro, flags: analisarResposta({ resposta, ferramentas: atual.ferramentas }) });
    if (atual.erro && /429|quota|rate/i.test(atual.erro)) break; // não insiste se a cota acabou
  }
  ws.close();
  return respostas;
}

// ── loop ─────────────────────────────────────────────────────────────────────────
const idsFalhos = (c) => c.cenarios.filter((x) => !x.ok).map((x) => x.id).sort().join('|');
const anterior = () => { try { return JSON.parse(readFileSync(join(OUT, 'latest.json'), 'utf8')); } catch { return null; } };

let prev = anterior();
let ultimo = null;
let motivoParada = `limite de ${CICLOS} ciclos`;
for (let ciclo = 1; ciclo <= CICLOS; ciclo++) {
  const t0 = Date.now();
  const cenarios = await rodarCenarios();
  const testes = SKIP_TESTS ? null : rodarTestes();
  const reflexao = REFLECT ? await refletirHistorico() : null;
  const vivo = LIVE ? await rodarAoVivo().catch((e) => ({ erro: e.message })) : null;

  const passou = cenarios.filter((c) => c.ok).length;
  const falhas = cenarios.filter((c) => !c.ok);
  const porCategoria = {};
  for (const c of cenarios) { (porCategoria[c.categoria] ||= { ok: 0, total: 0 }).total++; if (c.ok) porCategoria[c.categoria].ok++; }
  const card = { quando: new Date().toISOString(), ciclo, ms: Date.now() - t0, cenarios, resumo: { passou, total: cenarios.length, pontuacao: +(passou / cenarios.length).toFixed(3), porCategoria }, testes, reflexao, vivo };

  const regr = prev ? prev.cenarios.filter((p) => p.ok && !card.cenarios.find((c) => c.id === p.id)?.ok).map((p) => p.id) : [];
  const melh = prev ? card.cenarios.filter((c) => c.ok && prev.cenarios.find((p) => p.id === c.id && !p.ok)).map((c) => c.id) : [];
  card.comparacao = { regressoes: regr, melhorias: melh };

  writeFileSync(join(OUT, `ciclo_${new Date().toISOString().replace(/[:.]/g, '-')}.json`), JSON.stringify(card, null, 2));
  writeFileSync(join(OUT, 'latest.json'), JSON.stringify(card, null, 2));
  console.log(`ciclo ${ciclo}/${CICLOS}: cenários ${passou}/${cenarios.length}` + (testes ? ` · testes ${testes.passou}/${testes.total}` : '') + (regr.length ? ` · REGRESSÕES: ${regr.join(', ')}` : '') + (melh.length ? ` · melhorias: ${melh.length}` : ''));
  for (const f of falhas) console.log(`   ✖ ${f.id} — ${f.detalhe}  [olhar: ${f.area}]`);

  const semMudanca = prev && idsFalhos(prev) === idsFalhos(card) && !LIVE;
  prev = card;
  ultimo = card;
  if (!falhas.length && !(testes && testes.falhou)) { motivoParada = 'todos os cenários e testes passam — adicione cenários novos a partir de conversas reais'; break; }
  if (semMudanca) { motivoParada = 'platô: sem mudança de código entre ciclos o resultado é idêntico — corrija as falhas listadas e rode de novo'; break; }
}

// ── relatório ────────────────────────────────────────────────────────────────────
const c = ultimo;
const L = [];
L.push(`# Relatório de evolução — ${c.quando}`, '', `Parada: **${motivoParada}**`, '');
L.push('## Placar', '', `- Cenários: **${c.resumo.passou}/${c.resumo.total}** (${Math.round(c.resumo.pontuacao * 100)}%)`);
if (c.testes) L.push(`- Testes de regressão (sprint 22–23): **${c.testes.passou}/${c.testes.total}** em ${c.testes.arquivos} arquivos${c.testes.falhas.length ? ' — falhas: ' + c.testes.falhas.join('; ') : ''}`);
for (const [k, v] of Object.entries(c.resumo.porCategoria)) L.push(`  - ${k}: ${v.ok}/${v.total}`);
if (c.comparacao.regressoes.length) L.push('', `**Regressões vs. ciclo anterior:** ${c.comparacao.regressoes.join(', ')}`);
if (c.comparacao.melhorias.length) L.push('', `Melhorias vs. ciclo anterior: ${c.comparacao.melhorias.join(', ')}`);
const falhos = c.cenarios.filter((x) => !x.ok);
L.push('', '## Hipóteses (onde corrigir)', '');
if (!falhos.length) L.push('Nenhuma falha nos cenários atuais.');
for (const f of falhos) L.push(`- **${f.id}** — ${f.detalhe}\n  - olhar: \`${f.area}\``);
if (c.reflexao) {
  L.push('', '## Reflexão sobre respostas reais recentes (histórico)', '');
  if (c.reflexao.erro) L.push(c.reflexao.erro);
  else {
    L.push(`- Analisadas: ${c.reflexao.analisadas} · com bandeira: ${c.reflexao.com_falha} · tamanho médio: ${c.reflexao.tamanho_medio} caracteres · redundância média: ${c.reflexao.redundancia_media}`);
    for (const [k, v] of Object.entries(c.reflexao.por_bandeira)) L.push(`  - ${k}: ${v}`);
    for (const e of c.reflexao.exemplos) L.push(`  - exemplo (${e.flag}, ${e.quando}): ${String(e.detalhe).replace(/\n/g, ' ').slice(0, 140)}`);
    L.push('', '_Respostas antigas (anteriores às correções da sprint 23) refletem o comportamento antigo; compare a tendência entre ciclos._');
  }
}
if (c.vivo) {
  L.push('', '## Teste ao vivo (servidor real)', '');
  if (c.vivo.erro) L.push('Falhou: ' + c.vivo.erro);
  else for (const v of c.vivo) L.push(`- **${v.pergunta}** → ferramentas: ${v.ferramentas.join(', ') || 'nenhuma'} · ${v.ms} ms · bandeiras: ${v.flags.map((f) => f.flag).join(', ') || 'nenhuma'}${v.erro ? ' · erro: ' + v.erro : ''}\n  > ${v.resposta.replace(/\n/g, ' ').slice(0, 220)}`);
}
L.push('', '## Limites', '', '- O loop mede e propõe; não altera o código sozinho. Correções passam por revisão.', '- Cenários offline são determinísticos (não usam LLM); o modo `--live` usa cota real e é limitado.');
writeFileSync(join(OUT, 'RELATORIO.md'), L.join('\n') + '\n');
console.log(`\nparada: ${motivoParada}\nrelatório: data/evolution/RELATORIO.md`);
process.exitCode = falhos.length || (c.testes && c.testes.falhou) ? 1 : 0;
