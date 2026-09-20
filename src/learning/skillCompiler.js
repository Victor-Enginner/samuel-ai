/**
 * Skill Compiler — o "GEN + 3 GATES" do lifecycle de auto-skill (inspirado em Voyager).
 *
 * Fluxo: padrão/pedido → LLM gera código → GATE 1 (sintaxe) → GATE 2 (segurança) →
 * salva como PENDENTE → GATE 3 (você aprova) → vira tool ativa em user-tools/.
 *
 * Nada vira skill ativa sem passar pelos 3 gates E pela sua aprovação. Auto-evolução
 * sob controle humano — exatamente a filosofia do Kerneo.
 */

import { writeFileSync, readFileSync, existsSync, mkdirSync, unlinkSync, readdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { exec } from 'child_process';
import { promisify } from 'util';
import { callLLMText } from '../llm/router.js';

const execAsync = promisify(exec);
const __dirname = dirname(fileURLToPath(import.meta.url));
const USER_TOOLS_DIR = join(__dirname, '../tools/user-tools');
const PENDING_DIR    = join(__dirname, '..', '..', 'data', 'pending_skills');

function _ensureDirs() {
  for (const d of [USER_TOOLS_DIR, PENDING_DIR]) if (!existsSync(d)) mkdirSync(d, { recursive: true });
}

const TEMPLATE = `/**
 * Skill: {{NAME}}
 * {{DESCRIPTION}}
 * Gerada automaticamente pelo Samuel AI (auto-skill) — revisada e aprovada por humano.
 */
export default {
  name: '{{NAME}}',
  description: '{{DESCRIPTION}}',
  parameters: {{PARAMETERS}},
  async execute(args) {
{{CODE}}
  },
};
`;

const GEN_PROMPT = `Você gera skills JavaScript para um assistente local no Windows (Node.js 20+).
Regras OBRIGATÓRIAS:
- Use APENAS módulos nativos do Node (os, fs, path, url, util, child_process, http, https, crypto).
- NUNCA use require() — use import dinâmico.
- Para rodar comando do Windows, use SEMPRE este padrão (exec NÃO é awaitable sozinho):
    const { promisify } = await import('util');
    const execAsync = promisify((await import('child_process')).exec);
    const { stdout } = await execAsync('seu comando');
- NUNCA instale pacotes (npm). NUNCA leia/escreva fora do necessário. NUNCA apague em massa.
- A função execute(args) retorna { success, message } em sucesso ou { error } em falha.
- Código curto, seguro e direto ao ponto.

Tarefa: {{TASK}}

Responda APENAS com JSON válido (sem markdown, sem texto antes/depois):
{
  "name": "nome_snake_case",
  "description": "o que a skill faz, em português",
  "parameters": { "type": "object", "properties": {}, "required": [] },
  "code": "  const { exec } = await import('child_process');\\n  // ...\\n  return { success: true, message: 'ok' };"
}`;

// ─── GATE 1 — Sintático (AST/parse via node --check) ─────────────────────────
async function gateSyntax(fullCode) {
  _ensureDirs();
  const tmp = join(PENDING_DIR, `__chk_${Date.now()}.mjs`);
  try {
    writeFileSync(tmp, fullCode, 'utf-8');
    await execAsync(`node --check "${tmp}"`, { timeout: 8000, shell: true });
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: (err.stderr || err.message || '').toString().slice(0, 200) };
  } finally {
    try { unlinkSync(tmp); } catch { /* ok */ }
  }
}

// ─── GATE 2 — Semântico / Segurança (varredura de padrões perigosos) ─────────
const DANGER = [
  { re: /\brm\s+-rf\b|\bdel\s+\/[sf]|\brmdir\s+\/s|\brd\s+\/s|\bformat\s+[a-z]:|\bdiskpart\b|\bcipher\s+\/w/i, msg: 'deleção/formatação em massa' },
  { re: /\b(unlink|rm)Sync?\b.*recursive|rmSync\([^)]*recursive\s*:\s*true/i, msg: 'remoção recursiva de pastas' },
  { re: /\bshutdown\b|\bdiskpart\b|\bbcdedit\b|\breg\s+delete\b|\bvssadmin\b/i, msg: 'comando de sistema perigoso' },
  // Permitir instalação de pacotes em contexto controlado (agents/)
  { re: /\bnpm\s+(i|install)\b.*--prefix.*agents/i, msg: 'instalação permitida apenas em agents/' },
  { re: /\bnpm\s+(i|install)\b(?!.*--prefix.*agents)/i, msg: 'instalação de pacote externo (proibido fora de agents/)' },
  { re: /\byarn\s+add\b|\bpnpm\s+add\b/i, msg: 'instalação de pacote externo (proibido)' },
  { re: /\brequire\s*\(/, msg: 'uso de require() (use import dinâmico)' },
  { re: /while\s*\(\s*true\s*\)(?![\s\S]{0,200}\bbreak\b)/, msg: 'loop infinito sem break' },
  { re: /\bfetch\b|\bhttps?\.request\b|\baxios\b/i, msg: 'chamada de rede (revise o destino)' },
  { re: /\.env\b|process\.env\.[A-Z_]*KEY|API_KEY|SECRET|TOKEN/i, msg: 'acesso a segredos/credenciais' },
  // Bloquear accesso a arquivos fora do workspace
  { re: /\bfs\.(readFile|writeFile|unlink|rm)\s*\([^)]*\/etc\/|\/root\/|\/usr\/|\/bin\/|\/sbin\/|C:\\Windows/i, msg: 'acesso a arquivos de sistema' },
  { re: /\bchild_process\.(exec|spawn|fork)\s*\([^)]*\/etc\/|\/root\/|\/usr\/|\/bin\/|\/sbin\/|C:\\Windows/i, msg: 'execução em diretórios de sistema' },
];

function gateSafety(code) {
  const flags = [];
  for (const d of DANGER) if (d.re.test(code)) flags.push(d.msg);
  // Bloqueio duro: deleção em massa nunca passa
  const hardBlock = /\brm\s+-rf\b|\bdel\s+\/[sf]|\bformat\s+[a-z]:|\bdiskpart\b|rmSync\([^)]*recursive\s*:\s*true/i.test(code);
  return { ok: !hardBlock, blocked: hardBlock, flags };
}

// ─── GATE 2.5 — Sandbox de carga: importa o módulo isolado em processo separado.
// Confirma que carrega sem erro e expõe execute(). NÃO roda a lógica (só import).
async function gateLoad(fullCode) {
  _ensureDirs();
  const stamp = Date.now();
  const tmp   = join(PENDING_DIR, `__load_${stamp}.mjs`);
  const probe = join(PENDING_DIR, `__probe_${stamp}.mjs`);
  try {
    writeFileSync(tmp, fullCode, 'utf-8');
    const url = 'file://' + tmp.replace(/\\/g, '/');
    writeFileSync(probe, `import m from ${JSON.stringify(url)}; if(!m||typeof m.execute!=='function'){console.error('sem execute()');process.exit(1)} console.log('LOAD_OK')`, 'utf-8');
    const { stdout } = await execAsync(`node "${probe}"`, { timeout: 8000, shell: true });
    return { ok: /LOAD_OK/.test(stdout) };
  } catch (err) {
    return { ok: false, reason: (err.stderr || err.message || '').toString().slice(0, 160) };
  } finally {
    try { unlinkSync(tmp); } catch { /* ok */ }
    try { unlinkSync(probe); } catch { /* ok */ }
  }
}

// ─── Compilação a partir de um pedido/padrão ─────────────────────────────────
export async function compileSkill(task) {
  _ensureDirs();
  let raw;
  try {
    raw = await callLLMText(GEN_PROMPT.replace('{{TASK}}', task), '', 1200, { profile: 'code' });
  } catch (e) {
    return { ok: false, stage: 'gen', reason: `LLM falhou: ${e.message?.slice(0, 80)}` };
  }

  // Extrai o JSON da resposta
  let spec;
  try {
    const jsonStr = raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1);
    spec = JSON.parse(jsonStr);
  } catch {
    return { ok: false, stage: 'gen', reason: 'a IA não devolveu JSON válido' };
  }

  const name = String(spec.name || '').toLowerCase().replace(/[^a-z0-9_]/g, '_').slice(0, 48);
  if (!name) return { ok: false, stage: 'gen', reason: 'nome inválido' };

  const desc = String(spec.description || name).replace(/'/g, "\\'");
  const fullCode = TEMPLATE
    .replace(/\{\{NAME\}\}/g, name)
    .replace(/\{\{DESCRIPTION\}\}/g, desc)
    .replace('{{PARAMETERS}}', JSON.stringify(spec.parameters || { type: 'object', properties: {} }))
    .replace('{{CODE}}', String(spec.code || '    return { success: true };'));

  // GATE 1 — sintaxe (parse)
  const g1 = await gateSyntax(fullCode);
  if (!g1.ok) return { ok: false, stage: 'gate1', reason: g1.reason, name };

  // GATE 2 — segurança (varredura de padrões perigosos)
  const g2 = gateSafety(fullCode);
  if (g2.blocked) return { ok: false, stage: 'gate2', reason: `bloqueado: ${g2.flags.join(', ')}`, name };

  // GATE 2.5 — sandbox de carga: o módulo importa sem erro e expõe execute()?
  const g25 = await gateLoad(fullCode);
  if (!g25.ok) return { ok: false, stage: 'gate2', reason: `não carrega: ${g25.reason}`, name };

  // Salva como PENDENTE (Gate 3 = aprovação humana)
  writeFileSync(join(PENDING_DIR, `${name}.js`), fullCode, 'utf-8');
  return { ok: true, name, description: spec.description, code: fullCode, warnings: g2.flags };
}

// ─── Store de pendentes + aprovação (Gate 3) ─────────────────────────────────
export function listPendingSkills() {
  _ensureDirs();
  return readdirSync(PENDING_DIR)
    .filter(f => f.endsWith('.js'))
    .map(f => {
      const code = readFileSync(join(PENDING_DIR, f), 'utf-8');
      const desc = code.match(/description:\s*'([^']*)'/)?.[1] || '';
      return { name: f.replace('.js', ''), description: desc, code };
    });
}

export function approvePendingSkill(name) {
  _ensureDirs();
  const safe = String(name).replace(/[^a-z0-9_]/gi, '_');
  const src  = join(PENDING_DIR, `${safe}.js`);
  if (!existsSync(src)) return { ok: false, error: 'skill pendente não encontrada' };
  const dest = join(USER_TOOLS_DIR, `${safe}.js`);
  writeFileSync(dest, readFileSync(src, 'utf-8'), 'utf-8');
  try { unlinkSync(src); } catch { /* ok */ }
  return { ok: true, name: safe, message: `Skill "${safe}" aprovada e ativada.` };
}

export function rejectPendingSkill(name) {
  const safe = String(name).replace(/[^a-z0-9_]/gi, '_');
  const src  = join(PENDING_DIR, `${safe}.js`);
  if (existsSync(src)) { try { unlinkSync(src); } catch { /* ok */ } }
  return { ok: true, name: safe };
}
