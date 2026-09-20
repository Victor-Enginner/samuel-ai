/**
 * Testes do Salto 1 (Sandbox/Segurança) — Auditoria 2026-09-16
 * Valida: jail de paths, execução de skills sem shell, canary tokens,
 * approval gate real e honestidade do simulador MITRE.
 */
import { strict as assert } from 'assert';
import { checkPathJail, jailResolve } from '../src/tools/native/file_io.js';
import { buildSkillCommand, PYTHON_SKILL_NO_SHELL } from '../src/tools/native/python_skill.js';
import { ensureCanaries, checkCanary, canarySecrets, raiseCanaryAlert, readCanaryAlerts } from '../src/security/canary.js';
import { processApprovalResponse } from '../src/pipeline/approvalGate.js';

let fail = 0;
const check = (ok, desc) => {
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${desc}`);
  if (!ok) fail++;
};

console.log('🧪 Salto 1 — Sandbox & Segurança\n');

// ── Jail de paths ──────────────────────────────────────────────────────────────
check(checkPathJail('C:/Windows/System32/config').ok === false, 'jail rejeita C:/Windows/System32');
check(checkPathJail('C:/Windows/win.ini').ok === false, 'jail rejeita C:/Windows/win.ini');
check(checkPathJail(process.cwd() + '/data/x.txt').ok === true, 'jail aceita path dentro do projeto');
const traversal = checkPathJail(process.cwd() + '/../../../../../../Windows/notepad.exe');
check(traversal.ok === false, 'traversal ../../../../../../ sai do perfil e é bloqueado');
const traversalInside = checkPathJail(process.cwd() + '/data/../data/x.txt');
check(traversalInside.ok === true, 'traversal que PERMANECE no workspace é permitido');

const jr = jailResolve('C:/Windows/notepad.exe');
check(jr.ok === false && !!jr.error, 'jailResolve retorna {ok:false,error} para path externo');
const jrOk = jailResolve('notas.txt');
check(jrOk.ok === true, 'jailResolve resolve nome simples para o Desktop');

// ── Execução sem shell ─────────────────────────────────────────────────────────
check(PYTHON_SKILL_NO_SHELL === true, 'python_skill roda SEM shell (flag exportada)');
const cmd = buildSkillCommand('python', 'skill.py', { query: 'x" & del /q C:\\Users & "' });
check(cmd.shell === false && Array.isArray(cmd.args), 'comando monta argv array, shell:false');
check(cmd.args[1].includes('& del /q') === true, 'metacaracteres ficam como DADOS no argv (não interpretados)');
check(!('timeoutMs' in cmd) || cmd.file === 'python', 'buildSkillCommand mantém contrato {file,args,shell}');

// ── Canary tokens ──────────────────────────────────────────────────────────────
ensureCanaries();
const canaries = canarySecrets();
check(canaries.length >= 2, `canários plantados (${canaries.length})`);
check(canaries.every(c => checkCanary(c.path).hit), 'checkCanary detecta path de isca');
check(canaries.every(c => checkCanary(c.secret).hit), 'checkCanary detecta segredo-isca');
check(checkCanary('arquivo comum.txt').hit === false, 'checkCanary não dispara falso positivo');
raiseCanaryAlert({ source: 'teste_unitario', detail: 'simulação', canaryId: canaries[0].id });
check(readCanaryAlerts(5).some(a => a.source === 'teste_unitario'), 'alerta de canário registrado em JSONL');

// ── Approval gate REAL ─────────────────────────────────────────────────────────
const sid = 'test-session-gate';
const fakePlan = [{ function: { name: 'codar', arguments: JSON.stringify({ prompt: 'x', modo: 'completo', pasta: process.cwd() }) } }];

// Cenário: plano pendente, usuário confirma
processApprovalResponse({ sessionId: sid, effectiveMessage: 'ignora' }); // limpa estado residual, se houver
// Injeta pendência manualmente via gate (simula primeira passagem)
const { approvalGate } = await import('../src/pipeline/approvalGate.js');
const ctx1 = { sessionId: sid, plan: fakePlan, tools: [], onUpdate: () => {} };
const firstPass = await approvalGate(ctx1);
check(firstPass.stop === true && /sim/i.test(firstPass.response || ''), 'gate PAUSA e pede confirmação (não aprova sozinho)');

const resumed = await approvalGate({ sessionId: sid, effectiveMessage: 'sim', userMessage: 'sim', plan: null });
check(resumed.context?.plan?.length === 1, 'confirmação retoma o plano salvo');
check(resumed.context?.approvalResumed === true, 'retomada marcada com approvalResumed');

// Cenário: usuário cancela
const ctx2 = { sessionId: sid + '2', plan: fakePlan, tools: [], onUpdate: () => {} };
await approvalGate(ctx2);
const cancelled = processApprovalResponse({ sessionId: sid + '2', effectiveMessage: 'não', userMessage: 'não' });
check(cancelled.action === 'cancelled', 'negação cancela a pendência');

// Cenário: resposta ambígua mantém pendência
const ctx3 = { sessionId: sid + '3', plan: fakePlan, tools: [], onUpdate: () => {} };
await approvalGate(ctx3);
const amb = processApprovalResponse({ sessionId: sid + '3', effectiveMessage: 'talvez', userMessage: 'talvez' });
check(amb.action === 'ambiguous', 'resposta ambígua mantém a pendência');
processApprovalResponse({ sessionId: sid + '3', effectiveMessage: 'não', userMessage: 'não' }); // limpa

// ── Chimera honesto (importação das defesas reais) ────────────────────────────
const chimera = (await import('../src/tools/native/chimera_engine.js')).default;
const mitre = await chimera.execute({ action: 'simulacao_mitre' });
check(mitre.success === true, 'simulacao_mitre executa');
check(mitre.cenarios_avaliados === mitre.resumo_defesa.bloqueados + mitre.cenarios.filter(c => c.status !== 'BLOQUEADO').length, 'contagem de cenários consistente');
check(mitre.bloqueados === mitre.cenarios_avaliados, `score honesto 100% (bloqueados=${mitre.bloqueados}/${mitre.cenarios_avaliados})`);

console.log(fail === 0 ? '\n✅ SALTO 1: TODOS OS TESTES PASSARAM' : `\n❌ ${fail} FALHAS NO SALTO 1`);
process.exit(fail === 0 ? 0 : 1);
