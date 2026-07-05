/**
 * Analise segura de projeto para o modo desenvolvedor.
 * Nao altera arquivos: apenas mapeia estrutura, stack, scripts e riscos.
 */

import { existsSync, readFileSync, readdirSync, statSync } from 'fs';
import { join, resolve, extname, basename } from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

const IGNORE_DIRS = new Set([
  '.git', 'node_modules', 'dist', 'build', '.next', '.vite',
  'coverage', '__pycache__', '.venv', 'venv', 'data', 'tmp', 'temp',
]);

const TEXT_EXTS = new Set([
  '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.json', '.md',
  '.py', '.html', '.css', '.scss', '.yml', '.yaml', '.env', '.txt',
]);

function safeJson(path) {
  try { return JSON.parse(readFileSync(path, 'utf8')); } catch { return null; }
}

function walk(dir, { limit = 700 } = {}, acc = []) {
  if (acc.length >= limit) return acc;
  let entries = [];
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return acc; }

  for (const entry of entries) {
    if (acc.length >= limit) break;
    if (entry.isDirectory()) {
      if (!IGNORE_DIRS.has(entry.name)) walk(join(dir, entry.name), { limit }, acc);
      continue;
    }
    if (entry.isFile()) {
      const path = join(dir, entry.name);
      let size = 0;
      try { size = statSync(path).size; } catch { /* ignore */ }
      acc.push({ path, name: entry.name, ext: extname(entry.name).toLowerCase(), size });
    }
  }
  return acc;
}

function relative(root, path) {
  return path.startsWith(root) ? path.slice(root.length).replace(/^[/\\]/, '') : path;
}

async function gitStatus(root) {
  try {
    const { stdout } = await execFileAsync('git', ['status', '--short'], { cwd: root, timeout: 5000 });
    const lines = stdout.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    return {
      available: true,
      dirty: lines.length > 0,
      changed: lines.length,
      sample: lines.slice(0, 20),
    };
  } catch {
    return { available: false, dirty: null, changed: 0, sample: [] };
  }
}

function detectStack(root, files) {
  const packageJson = safeJson(join(root, 'package.json'));
  const pyproject = existsSync(join(root, 'pyproject.toml'));
  const requirements = existsSync(join(root, 'requirements.txt'));
  const hasVite = !!packageJson?.dependencies?.vite || !!packageJson?.devDependencies?.vite;
  const hasNext = !!packageJson?.dependencies?.next || !!packageJson?.devDependencies?.next;
  const hasReact = !!packageJson?.dependencies?.react || !!packageJson?.devDependencies?.react;
  const hasPython = pyproject || requirements || files.some(f => f.ext === '.py');

  return {
    node: !!packageJson,
    python: hasPython,
    frontend: hasVite || hasNext || hasReact || files.some(f => ['.html', '.css', '.tsx', '.jsx'].includes(f.ext)),
    framework: hasNext ? 'next' : hasVite ? 'vite' : hasReact ? 'react' : null,
    packageScripts: packageJson?.scripts || {},
  };
}

function validationCommands(stack, files) {
  const commands = [];
  if (stack.node) {
    if (stack.packageScripts.test) commands.push('npm test');
    if (stack.packageScripts.lint) commands.push('npm run lint');
    if (stack.packageScripts.build) commands.push('npm run build');
    const jsTargets = files.filter(f => ['.js', '.mjs', '.cjs'].includes(f.ext)).slice(0, 8);
    for (const f of jsTargets) commands.push(`node --check "${f.relative}"`);
  }
  if (stack.python) {
    commands.push('python -m py_compile <arquivos_alterados.py>');
  }
  return [...new Set(commands)].slice(0, 12);
}

function findLargeTextFiles(root, files) {
  return files
    .filter(f => TEXT_EXTS.has(f.ext) && f.size > 6000)
    .sort((a, b) => b.size - a.size)
    .slice(0, 20)
    .map(f => ({ path: relative(root, f.path), bytes: f.size }));
}

function summarizeExtensions(files) {
  const counts = {};
  for (const f of files) {
    const key = f.ext || '(sem ext)';
    counts[key] = (counts[key] || 0) + 1;
  }
  return Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([ext, count]) => ({ ext, count }));
}

export async function analyzeDevProject({ pasta = process.cwd() } = {}) {
  const root = resolve(pasta);
  if (!existsSync(root)) {
    return { ok: false, error: `Pasta nao encontrada: ${root}` };
  }
  const st = statSync(root);
  if (!st.isDirectory()) {
    return { ok: false, error: `O caminho nao e uma pasta: ${root}` };
  }

  const filesRaw = walk(root);
  const files = filesRaw.map(f => ({ ...f, relative: relative(root, f.path) }));
  const stack = detectStack(root, files);
  const git = await gitStatus(root);
  const largeTextFiles = findLargeTextFiles(root, filesRaw);
  const tests = files
    .filter(f => /(^|[\\/])(test|tests|__tests__)[\\/]|(\.test\.|\.spec\.)/i.test(f.relative))
    .slice(0, 25)
    .map(f => f.relative);

  const risks = [];
  if (git.available && git.dirty) risks.push(`Worktree com ${git.changed} arquivo(s) alterado(s); nao reverter mudanças sem confirmar.`);
  if (largeTextFiles.length) risks.push(`${largeTextFiles.length} arquivo(s) texto acima de 6KB; evitar reescrita completa.`);
  if (!stack.packageScripts.test && stack.node) risks.push('package.json sem script de teste.');
  if (filesRaw.length >= 700) risks.push('Mapeamento atingiu limite de 700 arquivos; projeto pode ser grande.');

  const commands = validationCommands(stack, files);
  const message = [
    `Projeto analisado: ${root}.`,
    `Arquivos mapeados: ${files.length}.`,
    stack.node ? 'Stack Node detectada.' : null,
    stack.python ? 'Stack Python detectada.' : null,
    stack.framework ? `Framework: ${stack.framework}.` : null,
    risks.length ? `Riscos: ${risks.join(' ')}` : 'Nenhum risco estrutural grande detectado.',
  ].filter(Boolean).join(' ');

  return {
    ok: true,
    root,
    filesCount: files.length,
    extensions: summarizeExtensions(files),
    stack,
    tests,
    largeTextFiles,
    git,
    validationCommands: commands,
    recommendedWorkflow: [
      'Ler arquivos alvo antes de editar.',
      'Planejar mudanca pequena.',
      'Editar com patch pontual.',
      'Rodar validacoes sugeridas.',
      'Reportar arquivos alterados e riscos restantes.',
    ],
    risks,
    message,
  };
}
