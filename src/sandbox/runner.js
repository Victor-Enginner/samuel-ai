/**
 * Sandbox runner — executa um AGENTE DE CÓDIGO numa CÓPIA do projeto e devolve um DIFF para aprovação.
 *
 * O que ele GARANTE (Fase 1, sem admin, sem virtualização — a sua BIOS não expõe o VT-x):
 *  1. O projeto original NÃO é tocado até `apply()` (que só roda depois da sua confirmação).
 *  2. O agente trabalha num clone independente: sem remote (não dá `git push` para o original),
 *     sem hooks do repo, HOME/TEMP redirecionados para dentro do sandbox.
 *  3. Ambiente LIMPO: nenhuma variável do Samuel (chaves de API, tokens) vaza; só o que for
 *     explicitamente liberado em `passEnv`.
 *  4. Teto de tempo e de memória (árvore de processos inteira), prioridade baixa (não trava o Ollama/voz).
 *  5. Saída via proxy com allowlist (cooperativo — ver proxy.js).
 *  6. O diff volta com alerta para arquivos "perigosos" (workflows, package.json, scripts, .env…).
 *
 * O que NÃO garante (precisa da Fase 2 — usuário Windows dedicado + firewall):
 *  - CONFINAMENTO DE ARQUIVOS: o agente roda com o SEU usuário do Windows; um comando malicioso ainda
 *    poderia mexer fora da pasta do sandbox. Por isso `codar_sandbox` NÃO libera o modo "completo".
 *  - Rede obrigatória (um programa que ignore o proxy conecta direto).
 */
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, rm, writeFile, readFile, readdir, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { createAllowlistProxy } from './proxy.js';
import { killTree, treeMemoryMB } from './procTree.js';

const execFileP = promisify(execFile);
const IS_WIN = process.platform === 'win32';

export const defaultHome = () => process.env.SBX_HOME || join(process.env.LOCALAPPDATA || os.homedir(), 'SamuelSandbox');

const MAX_CAPTURE = 200_000; // bytes de stdout/stderr guardados (fim da saída)
const MAX_PATCH_BYTES = 8 * 1024 * 1024;
const ID_RE = /^[a-z0-9]+-[a-f0-9]{8}$/;

// Arquivos cuja alteração merece olho humano ANTES de aplicar (podem executar código depois).
const RISKY = [
  /^\.github\//, /^\.husky\//, /^\.githooks\//, /(^|\/)\.gitmodules$/, /(^|\/)\.npmrc$/, /(^|\/)\.env/,
  /(^|\/)package\.json$/, /(^|\/)(Dockerfile|docker-compose[^/]*)$/, /\.(ps1|bat|cmd|sh|vbs|psm1)$/i,
  /(^|\/)(pre|post)-(commit|push|checkout|merge)$/,
];
export const isRiskyPath = (p) => RISKY.some((re) => re.test(p.replace(/\\/g, '/')));

// Variáveis do sistema que o agente precisa para o Windows/ferramentas funcionarem (nenhum segredo).
const KEEP_ENV = new Set([
  'systemroot', 'windir', 'comspec', 'pathext', 'path', 'number_of_processors', 'processor_architecture', 'os',
  'programfiles', 'programfiles(x86)', 'programw6432', 'programdata', 'commonprogramfiles', 'allusersprofile',
  'lang', 'lc_all', 'term', 'systemdrive', 'computername', 'username',
]);

/** Ambiente mínimo + redirecionamentos + proxy. Exportado para teste. */
export function buildEnv({ homeDir, tmpDir, proxyPort, passEnv = [], extraEnv = {} }) {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) if (KEEP_ENV.has(k.toLowerCase())) env[k] = v;
  const proxy = `http://127.0.0.1:${proxyPort}`;
  Object.assign(env, {
    HOME: homeDir, USERPROFILE: homeDir, APPDATA: join(homeDir, 'AppData', 'Roaming'), LOCALAPPDATA: join(homeDir, 'AppData', 'Local'),
    TEMP: tmpDir, TMP: tmpDir, TMPDIR: tmpDir,
    HTTP_PROXY: proxy, HTTPS_PROXY: proxy, http_proxy: proxy, https_proxy: proxy, NO_PROXY: '', no_proxy: '',
    NODE_USE_ENV_PROXY: '1', // Node 24: fetch/undici respeitam o proxy
    GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(homeDir, '.gitconfig'),
    SBX: '1',
  });
  for (const name of passEnv) if (process.env[name] !== undefined) env[name] = process.env[name];
  Object.assign(env, extraEnv);
  return env;
}

const UNSAFE_SHELL = /[&|<>^%!"`\r\n]/;
/** Monta a linha de comando p/ shell:true (necessário p/ shims .cmd no Windows). Recusa metacaracteres. */
export function shellLine(command, args = []) {
  const parts = [command, ...args];
  for (const p of parts) {
    if (typeof p !== 'string' || UNSAFE_SHELL.test(p)) throw new Error(`argumento inseguro para shell: ${JSON.stringify(p)}`);
  }
  return parts.map((p) => (/\s/.test(p) ? `"${p}"` : p)).join(' ');
}

async function git(args, { cwd, input, maxBuffer = 64 * 1024 * 1024 } = {}) {
  return await new Promise((res, rej) => {
    const child = execFile('git', ['-c', 'core.longpaths=true', '-c', 'core.quotepath=false', ...args], {
      cwd, maxBuffer, windowsHide: true, encoding: 'utf8', env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
    }, (err, stdout, stderr) => (err ? rej(Object.assign(err, { stderr })) : res({ stdout, stderr })));
    if (input !== undefined) child.stdin.end(input);
  });
}

const sameDir = (a, b) => (IS_WIN ? resolve(a).toLowerCase() === resolve(b).toLowerCase() : resolve(a) === resolve(b));

export function createSandbox({ home = defaultHome() } = {}) {
  const workRoot = join(home, 'work');
  const resultRoot = join(home, 'results');
  let running = Promise.resolve();
  // Uma tarefa por vez: máquina só com CPU, 4 núcleos — paralelo aqui só atrapalha o Ollama/voz.
  const serial = (fn) => {
    const p = running.then(fn, fn);
    running = p.catch(() => {});
    return p;
  };

  async function prepareWorkspace(projectDir, wsDir) {
    const { stdout: top0 } = await git(['rev-parse', '--show-toplevel'], { cwd: projectDir });
    const top = resolve(top0.trim());
    const { stdout: head } = await git(['rev-parse', 'HEAD'], { cwd: top }).catch(() => {
      throw new Error('o projeto precisa ser um repositório git com pelo menos 1 commit');
    });
    const sourceHead = head.trim();
    const subdir = resolve(projectDir).length > top.length ? resolve(projectDir).slice(top.length + 1) : '';
    const repo = join(wsDir, 'repo');
    await mkdir(wsDir, { recursive: true });
    await git(['clone', '--quiet', '--no-hardlinks', '--no-tags', top, repo]);
    await git(['remote', 'remove', 'origin'], { cwd: repo }); // sem remote: o agente não consegue dar push no original
    await git(['config', 'user.name', 'samuel-sandbox'], { cwd: repo });
    await git(['config', 'user.email', 'sandbox@samuel.local'], { cwd: repo });

    // Mudanças NÃO commitadas (rastreadas) do original entram no clone e viram a "base": o diff final
    // mostra só o que o AGENTE mudou, e aplica limpo sobre o seu estado atual.
    const { stdout: dirty } = await git(['diff', 'HEAD', '--binary'], { cwd: top });
    if (dirty.trim()) {
      await git(['apply', '--whitespace=nowarn', '-'], { cwd: repo, input: dirty });
      await git(['add', '-A'], { cwd: repo });
      await git(['commit', '--quiet', '-m', 'sbx-base (mudanças locais do projeto)', '--no-verify'], { cwd: repo });
    }
    const { stdout: base } = await git(['rev-parse', 'HEAD'], { cwd: repo });
    const { stdout: st } = await git(['status', '--porcelain', '--untracked-files=all'], { cwd: top });
    const untrackedSkipped = st.split('\n').filter((l) => l.startsWith('??')).length;
    return { repo, cwd: subdir ? join(repo, subdir) : repo, baseCommit: base.trim(), sourceHead, repoTop: top, subdir, untrackedSkipped };
  }

  async function collectDiff(repo, baseCommit) {
    await git(['add', '-A'], { cwd: repo });
    const [{ stdout: ns }, { stdout: num }] = await Promise.all([
      git(['diff', '--cached', '--name-status', baseCommit], { cwd: repo }),
      git(['diff', '--cached', '--numstat', baseCommit], { cwd: repo }),
    ]);
    const files = ns.split('\n').filter(Boolean).map((l) => {
      const [status, ...rest] = l.split('\t');
      return { status: status[0], path: rest[rest.length - 1] };
    });
    let added = 0;
    let deleted = 0;
    for (const l of num.split('\n').filter(Boolean)) {
      const [a, d] = l.split('\t');
      added += Number(a) || 0;
      deleted += Number(d) || 0;
    }
    let patch = '';
    let tooLarge = false;
    if (files.length) {
      try {
        patch = (await git(['diff', '--cached', '--binary', '--no-color', baseCommit], { cwd: repo, maxBuffer: MAX_PATCH_BYTES + 1024 * 1024 })).stdout;
        if (Buffer.byteLength(patch) > MAX_PATCH_BYTES) tooLarge = true;
      } catch {
        tooLarge = true;
      }
    }
    return { files, added, deleted, patch: tooLarge ? '' : patch, tooLarge };
  }

  async function runOne(task) {
    const t0 = Date.now();
    const {
      projectDir, command, args = [], input, timeoutMs = 600_000, maxMemMB = 3072,
      allowHosts = [], allowLocalPorts = [], passEnv = [], extraEnv = {}, shell = false, keep = false,
    } = task || {};
    if (!projectDir || !existsSync(projectDir)) throw new Error(`pasta do projeto não encontrada: ${projectDir}`);
    if (!command) throw new Error('command é obrigatório');

    const id = `${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
    const wsDir = join(workRoot, id);
    const outDir = join(resultRoot, id);
    await mkdir(outDir, { recursive: true });

    let proxy;
    try {
      const ws = await prepareWorkspace(resolve(projectDir), wsDir);
      const homeDir = join(wsDir, 'home');
      const tmpDir = join(wsDir, 'tmp');
      await mkdir(join(homeDir, 'AppData', 'Roaming'), { recursive: true });
      await mkdir(join(homeDir, 'AppData', 'Local'), { recursive: true });
      await mkdir(tmpDir, { recursive: true });

      proxy = createAllowlistProxy({ allowHosts, allowLocalPorts });
      const { port } = await proxy.start();
      const env = buildEnv({ homeDir, tmpDir, proxyPort: port, passEnv, extraEnv });

      // ── executa o agente ──
      let stdout = '';
      let stderr = '';
      let timedOut = false;
      let memKilled = null;
      let peakMemMB = 0;
      let spawnError = null;

      const exit = await new Promise((done) => {
        const opts = { cwd: ws.cwd, env, windowsHide: true, detached: !IS_WIN };
        let child;
        try {
          child = shell ? spawn(shellLine(command, args), { ...opts, shell: true }) : spawn(command, args, opts);
        } catch (e) {
          spawnError = e.message;
          return done({ code: null });
        }
        try {
          os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); // não sufoca Ollama/voz
        } catch { /* sem permissão: segue */ }

        let finished = false;
        const finish = (v) => {
          if (finished) return;
          finished = true;
          clearTimeout(timer);
          clearInterval(memTimer);
          done(v);
        };
        const cap = (cur, d) => (cur + d.toString()).slice(-MAX_CAPTURE);
        child.stdout.on('data', (d) => (stdout = cap(stdout, d)));
        child.stderr.on('data', (d) => (stderr = cap(stderr, d)));
        child.on('error', (e) => {
          spawnError = e.message;
          finish({ code: null });
        });
        child.on('close', (code) => finish({ code }));

        const timer = setTimeout(async () => {
          timedOut = true;
          await killTree(child.pid);
          setTimeout(() => finish({ code: null }), 3000); // netos segurando o pipe: não espera para sempre
        }, timeoutMs);

        let measuring = false;
        const memTimer = setInterval(async () => {
          if (measuring || !maxMemMB) return;
          measuring = true;
          const mb = await treeMemoryMB(child.pid);
          measuring = false;
          if (mb == null) return;
          peakMemMB = Math.max(peakMemMB, mb);
          if (mb > maxMemMB && !memKilled) {
            memKilled = mb;
            await killTree(child.pid);
            setTimeout(() => finish({ code: null }), 3000);
          }
        }, 5000);

        if (input !== undefined) {
          child.stdin.on('error', () => {});
          child.stdin.end(String(input));
        } else {
          child.stdin.end();
        }
      });

      // ── diff ──
      const d = await collectDiff(ws.repo, ws.baseCommit);
      const files = d.files.map((f) => ({ ...f, risky: isRiskyPath(f.path) }));
      const result = {
        id,
        ok: exit.code === 0 && !timedOut && !memKilled && !spawnError,
        exitCode: exit.code,
        timedOut,
        memKilledMB: memKilled,
        peakMemMB,
        spawnError,
        durationMs: Date.now() - t0,
        stdout: stdout.trim(),
        stderr: stderr.trim(),
        files,
        riskyFiles: files.filter((f) => f.risky).map((f) => f.path),
        linesAdded: d.added,
        linesDeleted: d.deleted,
        patchTooLarge: d.tooLarge,
        hasPatch: !!d.patch,
        blocked: proxy.stats.blocked,
        networkAllowed: proxy.stats.allowed,
        networkEnforcement: 'cooperative',
        untrackedSkipped: ws.untrackedSkipped,
        repoTop: ws.repoTop,
        sourceHead: ws.sourceHead,
        applied: false,
        createdAt: new Date().toISOString(),
      };
      if (d.patch) await writeFile(join(outDir, 'patch.diff'), d.patch, 'utf8');
      await writeFile(join(outDir, 'result.json'), JSON.stringify(result, null, 2), 'utf8');
      return result;
    } finally {
      if (proxy) await proxy.stop().catch(() => {});
      if (!keep) await rm(wsDir, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }).catch(() => {});
    }
  }

  async function readResult(id) {
    if (!ID_RE.test(String(id))) throw new Error('id inválido');
    const p = join(resultRoot, id, 'result.json');
    if (!existsSync(p)) throw new Error(`resultado não encontrado: ${id}`);
    return JSON.parse(await readFile(p, 'utf8'));
  }

  /** Aplica o patch no projeto ORIGINAL (deixa como mudança não commitada para você revisar). */
  async function apply(id, { projectDir } = {}) {
    const r = await readResult(id);
    if (r.applied) throw new Error('este resultado já foi aplicado');
    if (!r.hasPatch) throw new Error(r.patchTooLarge ? 'patch grande demais para aplicar automaticamente' : 'não há mudanças para aplicar');
    if (projectDir) {
      const { stdout } = await git(['rev-parse', '--show-toplevel'], { cwd: projectDir });
      if (!sameDir(stdout.trim(), r.repoTop)) throw new Error('a pasta informada não é o repositório de onde saiu este resultado');
    }
    const patch = join(resultRoot, id, 'patch.diff');
    const warnings = [];
    const { stdout: head } = await git(['rev-parse', 'HEAD'], { cwd: r.repoTop });
    if (head.trim() !== r.sourceHead) warnings.push('o HEAD do projeto mudou desde a execução; verificando se o patch ainda aplica');
    try {
      await git(['apply', '--check', '--whitespace=nowarn', patch], { cwd: r.repoTop });
    } catch (e) {
      throw new Error(`o patch não aplica limpo no estado atual do projeto: ${(e.stderr || e.message).slice(0, 300)}`);
    }
    await git(['apply', '--whitespace=nowarn', patch], { cwd: r.repoTop });
    r.applied = true;
    r.appliedAt = new Date().toISOString();
    await writeFile(join(resultRoot, id, 'result.json'), JSON.stringify(r, null, 2), 'utf8');
    return { id, files: r.files, warnings };
  }

  async function discard(id) {
    if (!ID_RE.test(String(id))) throw new Error('id inválido');
    await rm(join(resultRoot, id), { recursive: true, force: true });
    await rm(join(workRoot, id), { recursive: true, force: true }).catch(() => {});
    return { id, discarded: true };
  }

  async function list(limit = 20) {
    if (!existsSync(resultRoot)) return [];
    const ids = (await readdir(resultRoot)).filter((i) => ID_RE.test(i));
    const items = [];
    for (const id of ids) {
      try {
        const r = await readResult(id);
        items.push({ id, createdAt: r.createdAt, ok: r.ok, applied: r.applied, files: r.files.length, hasPatch: r.hasPatch, repoTop: r.repoTop });
      } catch { /* ignora resultado corrompido */ }
    }
    return items.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)).slice(0, limit);
  }

  /** Apaga resultados/áreas de trabalho com mais de N dias (disco livre é pouco: ~40 GB). */
  async function prune({ olderThanDays = 7 } = {}) {
    const cutoff = Date.now() - olderThanDays * 86_400_000;
    let removed = 0;
    for (const root of [resultRoot, workRoot]) {
      if (!existsSync(root)) continue;
      for (const name of await readdir(root)) {
        const p = join(root, name);
        if (!p.startsWith(root + sep)) continue;
        const s = await stat(p).catch(() => null);
        if (s && s.mtimeMs < cutoff) {
          await rm(p, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
          removed++;
        }
      }
    }
    return { removed };
  }

  return { home, run: (task) => serial(() => runOne(task)), apply, discard, list, get: readResult, prune };
}
