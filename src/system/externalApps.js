/**
 * externalApps — ciclo de vida VERIFICADO de programas externos (MoneyPrinter, estúdios de IA, Open Notebook, MiniMax CLI).
 * Registro em data/apps_externas.json; o modelo só escolhe um `id` do registro — nunca envia comando/caminho/URL.
 *
 * Garantias:
 *  • "iniciado" só é dito depois de a URL de saúde responder (senão: aviso honesto com o log);
 *  • `parar` só encerra PIDs que ESTE módulo iniciou (state.json) e que ainda existem — nunca "mata por nome";
 *  • pré-requisitos ausentes (Docker, mmx, node_modules) viram bloqueio explicado, não tentativa cega;
 *  • instalar roda passos fixos do registro, `npm install` sempre com --ignore-scripts, com timeout e log.
 */
import { spawn, execFile } from 'node:child_process';
import { existsSync, mkdirSync, openSync, readFileSync, writeFileSync, closeSync, statSync } from 'node:fs';
import { join, dirname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const DEFAULT_REGISTRY = JSON.parse(readFileSync(join(ROOT, 'data', 'apps_externas.json'), 'utf8'));
const DEFAULT_STATE_DIR = join(ROOT, 'data', 'apps_externas');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const run = (cmd, args, timeout = 8000) =>
  new Promise((res) => execFile(cmd, args, { windowsHide: true, timeout }, (err, stdout, stderr) => res({ ok: !err, code: err?.code ?? 0, out: String(stdout || ''), err: String(stderr || '') })));

export function getApp(id, registry = DEFAULT_REGISTRY) {
  const app = registry.apps.find((a) => a.id === String(id || '').toLowerCase());
  if (!app) throw new Error(`app desconhecido: "${id}". Disponíveis: ${registry.apps.map((a) => a.id).join(', ')}`);
  return app;
}

export function appDir(app) {
  const env = app.caminho_env && process.env[app.caminho_env];
  const c = env || app.caminho;
  return isAbsolute(c) ? c : resolve(ROOT, c);
}

// ── estado (PIDs que NÓS iniciamos) ───────────────────────────────────────────────
function loadState(stateDir) {
  try { return JSON.parse(readFileSync(join(stateDir, 'state.json'), 'utf8')); } catch { return {}; }
}
function saveState(stateDir, st) {
  mkdirSync(stateDir, { recursive: true });
  writeFileSync(join(stateDir, 'state.json'), JSON.stringify(st, null, 2));
}
async function pidVivo(pid) {
  const r = await run('tasklist', ['/FI', `PID eq ${Number(pid)}`, '/FO', 'CSV', '/NH']);
  return r.ok && new RegExp(`"${Number(pid)}"`).test(r.out);
}

export async function saudavel(url, timeoutMs = 2500) {
  if (!url) return false;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), redirect: 'manual' });
    return r.status < 500; // qualquer resposta HTTP = alguém escutando
  } catch { return false; }
}

async function prereq(app, dir) {
  const falta = [];
  if (!existsSync(dir) || !existsSync(join(dir, app.marcador || ''))) falta.push(`pasta/arquivo não encontrado: ${dir}${app.marcador ? ` (${app.marcador})` : ''}`);
  for (const b of app.exige || []) if (!(await run('where', [b])).ok) falta.push(`${b} não está instalado`);
  if (app.binario && !(await run('where', [app.binario])).ok) falta.push(`comando "${app.binario}" não está instalado (use action=instalar)`);
  if (app.prontidao && !existsSync(join(dir, app.prontidao))) falta.push(`dependências não instaladas (${app.prontidao} ausente) — use action=instalar`);
  const py = (app.processos || []).map((p) => p.cmd[0]).find((c) => /\.exe$/i.test(c));
  if (py && !existsSync(join(dir, py))) falta.push(`executável não encontrado: ${join(dir, py)}`);
  return falta;
}

// ── consultas ─────────────────────────────────────────────────────────────────────
export async function statusApp(id, { registry = DEFAULT_REGISTRY, stateDir = DEFAULT_STATE_DIR } = {}) {
  const app = getApp(id, registry);
  const dir = appDir(app);
  const st = loadState(stateDir)[app.id];
  const bloqueios = await prereq(app, dir);
  const saude = (app.processos || []).map((p) => p.saude).filter(Boolean)[0];
  const respondendo = saude ? await saudavel(saude) : null;
  const pids = [];
  for (const p of st?.procs || []) pids.push({ nome: p.nome, pid: p.pid, vivo: await pidVivo(p.pid) });
  return {
    id: app.id, nome: app.nome, tipo: app.tipo, pasta: dir,
    presente: existsSync(dir), pronto_para_iniciar: bloqueios.length === 0, bloqueios,
    rodando: respondendo, url: app.url || null, processos_iniciados_pelo_samuel: pids,
    custo: app.custo, requer: app.requer,
  };
}

export async function listarApps(opts = {}) {
  const registry = opts.registry || DEFAULT_REGISTRY;
  const out = [];
  for (const a of registry.apps) {
    const s = await statusApp(a.id, opts);
    out.push({ id: s.id, nome: s.nome, tipo: s.tipo, presente: s.presente, pronto_para_iniciar: s.pronto_para_iniciar, rodando: s.rodando, custo: s.custo, bloqueio_principal: s.bloqueios[0] || null });
  }
  return out;
}

// ── iniciar ───────────────────────────────────────────────────────────────────────
function argvDe(cmd) {
  // npm/npx/uv são .cmd no Windows → via cmd.exe /c (argumentos vêm SÓ do registro)
  if (/^(npm|npx|pnpm|yarn|mmx)$/i.test(cmd[0])) return ['cmd.exe', ['/c', ...cmd]];
  return [cmd[0] === 'node' ? process.execPath : cmd[0], cmd.slice(1)];
}

export async function iniciarApp(id, { registry = DEFAULT_REGISTRY, stateDir = DEFAULT_STATE_DIR, timeoutS } = {}) {
  const app = getApp(id, registry);
  const dir = appDir(app);
  const bloqueios = await prereq(app, dir);
  if (bloqueios.length) return { sucesso: false, id: app.id, iniciado: false, bloqueios, aviso: 'não iniciei: pré-requisitos ausentes' };
  if (!app.processos?.length) return { sucesso: false, id: app.id, aviso: 'este app não é um serviço (use a tool específica)' };

  const saudeUrl = app.processos.map((p) => p.saude).filter(Boolean)[0];
  if (saudeUrl && (await saudavel(saudeUrl))) return { sucesso: true, verificado: true, id: app.id, ja_estava_rodando: true, url: app.url || saudeUrl };

  const logDir = join(stateDir, 'logs');
  mkdirSync(logDir, { recursive: true });
  const state = loadState(stateDir);
  const procs = [];
  for (const p of app.processos) {
    const log = join(logDir, `${app.id}-${p.nome}.log`);
    const fd = openSync(log, 'a');
    try {
      const [exe, args] = argvDe(p.cmd);
      const alvo = /[\\/]/.test(exe) && !isAbsolute(exe) ? join(dir, exe) : exe; // ".venv\Scripts\python.exe" é relativo ao app; "cmd.exe" não
      const child = spawn(alvo, args, { cwd: dir, detached: true, stdio: ['ignore', fd, fd], windowsHide: true });
      child.on('error', () => {});
      child.unref();
      if (child.pid) procs.push({ nome: p.nome, pid: child.pid, inicio: new Date().toISOString(), log, termina: !!p.termina });
    } finally { closeSync(fd); }
  }
  state[app.id] = { procs };
  saveState(stateDir, state);

  // verificação: a URL de saúde precisa responder
  const limite = Date.now() + (timeoutS ?? app.timeout_s ?? 30) * 1000;
  while (saudeUrl && Date.now() < limite) {
    if (await saudavel(saudeUrl, 2000)) return { sucesso: true, verificado: true, id: app.id, url: app.url || saudeUrl, pids: procs.map((p) => p.pid), logs: procs.map((p) => p.log) };
    await sleep(1000);
  }
  const cauda = (() => { try { return readFileSync(procs[0].log, 'utf8').split(/\r?\n/).slice(-8).join('\n'); } catch { return ''; } })();
  return { sucesso: false, verificado: false, id: app.id, iniciado: procs.length > 0, pids: procs.map((p) => p.pid), aviso: `processos disparados, mas ${saudeUrl || 'a saúde'} não respondeu em ${timeoutS ?? app.timeout_s ?? 30}s`, ultimas_linhas_do_log: cauda, log: procs[0]?.log };
}

// ── parar ─────────────────────────────────────────────────────────────────────────
export async function pararApp(id, { registry = DEFAULT_REGISTRY, stateDir = DEFAULT_STATE_DIR } = {}) {
  const app = getApp(id, registry);
  const state = loadState(stateDir);
  const procs = state[app.id]?.procs || [];
  if (!procs.length) {
    const rodando = await saudavel((app.processos || []).map((p) => p.saude).filter(Boolean)[0]);
    return { sucesso: true, id: app.id, encerrados: [], aviso: rodando ? 'está rodando, mas NÃO foi iniciado pelo Samuel — não vou encerrar processos que não são meus; feche-o você mesmo.' : 'nada para parar' };
  }
  const encerrados = [];
  for (const p of procs) {
    if (!(await pidVivo(p.pid))) continue;
    const r = await run('taskkill', ['/PID', String(Number(p.pid)), '/T', '/F'], 15000);
    encerrados.push({ nome: p.nome, pid: p.pid, ok: r.ok });
  }
  delete state[app.id];
  saveState(stateDir, state);
  const saude = (app.processos || []).map((p) => p.saude).filter(Boolean)[0];
  let ainda = false;
  if (saude) { await sleep(1200); ainda = await saudavel(saude, 1500); }
  return { sucesso: !ainda, verificado: true, id: app.id, encerrados, ainda_respondendo: ainda };
}

// ── instalar (passos fixos, sem scripts de ciclo de vida) ─────────────────────────
export async function instalarApp(id, { registry = DEFAULT_REGISTRY, stateDir = DEFAULT_STATE_DIR } = {}) {
  const app = getApp(id, registry);
  const dir = appDir(app);
  if (!existsSync(dir)) return { sucesso: false, id: app.id, aviso: `pasta não encontrada: ${dir}` };
  if (!app.instalar?.length) return { sucesso: true, id: app.id, aviso: 'nada a instalar por este caminho (veja "requer" no status)' };
  mkdirSync(join(stateDir, 'logs'), { recursive: true });
  const log = join(stateDir, 'logs', `${app.id}-instalar.log`);
  const passos = [];
  for (const passo of app.instalar) {
    const cmd = passo.cmd;
    if (cmd[0] === 'npm' && cmd[1] === 'install' && !cmd.includes('--ignore-scripts') && !cmd.includes('-g')) cmd.push('--ignore-scripts'); // defesa em profundidade
    const [exe, args] = argvDe(cmd);
    const r = await new Promise((res) => {
      const fd = openSync(log, 'a');
      const c = spawn(exe, args, { cwd: dir, stdio: ['ignore', fd, fd], windowsHide: true });
      const timer = setTimeout(() => { run('taskkill', ['/PID', String(c.pid), '/T', '/F']); res({ code: 'timeout' }); }, 15 * 60_000);
      c.on('close', (code) => { clearTimeout(timer); closeSync(fd); res({ code }); });
      c.on('error', (e) => { clearTimeout(timer); closeSync(fd); res({ code: 'erro', erro: e.message }); });
    });
    passos.push({ rotulo: passo.rotulo, comando: cmd.join(' '), codigo_de_saida: r.code, ok: r.code === 0 });
    if (r.code !== 0) return { sucesso: false, id: app.id, passos, log, aviso: `passo falhou: ${passo.rotulo}` };
  }
  const s = await statusApp(id, { registry, stateDir });
  return { sucesso: true, verificado: s.bloqueios.length === 0, id: app.id, passos, log, bloqueios_restantes: s.bloqueios };
}

export async function abrirApp(id, { registry = DEFAULT_REGISTRY } = {}) {
  const app = getApp(id, registry);
  if (!app.url) return { sucesso: false, aviso: 'este app não tem interface web' };
  if (!(await saudavel(app.processos?.map((p) => p.saude).filter(Boolean)[0] || app.url))) return { sucesso: false, id: app.id, aviso: 'não está rodando; use action=iniciar antes' };
  spawn('cmd.exe', ['/c', 'start', '', app.url], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  return { sucesso: true, id: app.id, url: app.url };
}

export const _internals = { statSync };
