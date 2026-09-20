/**
 * appFinder — descobre e abre PROGRAMAS INSTALADOS no Windows, e confirma se abriu de verdade.
 *
 * Origem (conversa real de 2026-09-20): "abre o CapCut" — o Samuel rodava `start "" "capcut"` (só funciona se o
 * CapCut estiver no PATH; o dele não está: fica em AppData\Local\CapCut\Apps) e mesmo assim respondia "concluído".
 * E "descubra onde está o CapCut" → "não há ferramenta de inspeção do Windows". Aqui: índice real do que está instalado
 * (atalhos do Menu Iniciar → exe real, apps da Loja, App Paths) + resolução tolerante a fala mal transcrita
 * ("ketchup" → CapCut) + verificação do processo.
 *
 * SEGURANÇA: só abre o que consta no índice de instalados. Nunca executa caminho arbitrário nem comando livre;
 * o único argumento aceito é um ARQUIVO existente (validado pelo chamador contra o jail).
 */
import { execFile, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { basename, extname } from 'node:path';

// ── normalização e aliases ──────────────────────────────────────────────────────
export const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9+#\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Variantes faladas/mal transcritas → nome canônico. SÓ traduz o texto da busca; nunca cria programa que não esteja instalado. */
export const ALIASES = [
  { canon: 'capcut', names: ['capcut', 'cap cut', 'capcute', 'capicute', 'caput', 'ketchup', 'kepcut', 'capcat', 'cap cute'] },
  { canon: 'visual studio code', names: ['vscode', 'vs code', 'vis code', 'visual studio code', 'codigo do visual studio', 'code'] },
  { canon: 'cursor', names: ['cursor', 'cursor ai', 'kursor', 'cursor editor'] },
  { canon: 'kiro', names: ['kiro', 'kyro', 'quiro'] },
  { canon: 'claude', names: ['claude', 'claude desktop', 'cloud desktop'] },
  { canon: 'obs studio', names: ['obs', 'obs studio', 'o b s'] },
  { canon: 'obsidian', names: ['obsidian', 'obisidian'] },
  { canon: 'opencode', names: ['opencode', 'open code'] },
  { canon: 'antigravity', names: ['antigravity', 'anti gravity', 'antigravidade'] },
  { canon: 'windsurf', names: ['windsurf', 'wind surf'] },
  { canon: 'notepad', names: ['bloco de notas', 'notepad', 'bloco notas'] },
  { canon: 'notepad++', names: ['notepad++', 'notepad mais mais', 'notepad plus plus'] },
  { canon: 'calculadora', names: ['calculadora', 'calculator', 'calc'] },
  { canon: 'terminal', names: ['terminal', 'windows terminal', 'terminal do windows'] },
  { canon: 'powershell', names: ['powershell', 'power shell'] },
  { canon: 'explorador de arquivos', names: ['explorador de arquivos', 'explorer', 'explorador', 'file explorer'] },
  { canon: 'google chrome', names: ['chrome', 'google chrome', 'cromo'] },
  { canon: 'microsoft edge', names: ['edge', 'microsoft edge'] },
  { canon: 'firefox', names: ['firefox', 'fire fox'] },
  { canon: 'spotify', names: ['spotify', 'espotifai'] },
  { canon: 'whatsapp', names: ['whatsapp', 'whats app', 'zap', 'zapzap'] },
  { canon: 'discord', names: ['discord', 'discorde'] },
  { canon: 'pycharm', names: ['pycharm', 'py charm', 'pai charm'] },
  { canon: 'intellij idea', names: ['intellij', 'intelij', 'intellij idea'] },
  { canon: 'webstorm', names: ['webstorm', 'web storm'] },
  { canon: 'sublime text', names: ['sublime', 'sublime text'] },
  { canon: 'android studio', names: ['android studio'] },
  { canon: 'davinci resolve', names: ['davinci', 'da vinci', 'davinci resolve'] },
  { canon: 'blender', names: ['blender', 'blenda'] },
  { canon: 'postman', names: ['postman'] },
  { canon: 'docker desktop', names: ['docker', 'docker desktop'] },
];

const IGNORE = /(uninstall|desinstal|readme|license|licen[cç]a|documenta|help|ajuda|release notes|website|site\b)/i;

// ── pontuação (pura, testável) ──────────────────────────────────────────────────
export function levenshtein(a, b) {
  if (a === b) return 0;
  const m = a.length;
  const n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}

export function scoreName(query, name) {
  const q = norm(query);
  const n = norm(name);
  if (!q || !n) return 0;
  if (q === n) return 1;
  if (n.startsWith(q + ' ') || q.startsWith(n + ' ')) return 0.93;
  if (n.startsWith(q) || q.startsWith(n)) return 0.9;
  if (q.length >= 3 && n.split(' ').includes(q)) return 0.88;
  if (q.length >= 4 && n.includes(q)) return 0.85;
  const ratio = 1 - levenshtein(q, n) / Math.max(q.length, n.length);
  return ratio >= 0.78 ? +(ratio * 0.9).toFixed(3) : 0;
}

/** Termos de busca a partir da fala: a própria frase + o nome canônico se ela for um alias conhecido. */
export function searchTerms(query) {
  const q = norm(query);
  const terms = new Set([q]);
  for (const a of ALIASES) if (a.names.some((x) => norm(x) === q)) terms.add(norm(a.canon));
  return [...terms];
}

/**
 * @param {string} query
 * @param {Array<{name:string}>} index  programas instalados
 * @returns {{ best: object|null, score: number, ambiguous: boolean, candidates: Array<{name:string, score:number}> }}
 */
export function resolveApp(query, index) {
  const terms = searchTerms(query);
  const scored = index
    .filter((e) => !IGNORE.test(e.name))
    .map((e) => ({ entry: e, score: Math.max(...terms.map((t) => scoreName(t, e.name))) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
  const top = scored[0];
  const candidates = scored.slice(0, 4).map((x) => ({ name: x.entry.name, score: x.score }));
  if (!top) return { best: null, score: 0, ambiguous: false, candidates: [] };
  const second = scored.find((x) => x.entry !== top.entry && norm(x.entry.name) !== norm(top.entry.name));
  const ambiguous = !!second && top.score < 1 && top.score - second.score < 0.04;
  return { best: top.entry, score: top.score, ambiguous, candidates };
}

/** Mescla entradas repetidas (mesmo nome), preferindo a que tem exe real. */
export function mergeIndex(raw) {
  const byName = new Map();
  for (const e of raw) {
    if (!e?.name || IGNORE.test(e.name)) continue;
    const key = norm(e.name);
    const cur = byName.get(key);
    const hasExe = e.exe && /\.exe$/i.test(e.exe) && existsSync(e.exe);
    if (!cur) byName.set(key, { ...e, exe: hasExe ? e.exe : undefined });
    else {
      if (hasExe && !cur.exe) cur.exe = e.exe;
      if (e.appId && !cur.appId) cur.appId = e.appId;
      if (e.lnk && !cur.lnk) cur.lnk = e.lnk;
    }
  }
  return [...byName.values()];
}

// ── descoberta (PowerShell, 1 chamada) ──────────────────────────────────────────
const PS_DISCOVER = `
$ErrorActionPreference='SilentlyContinue'
$out = New-Object System.Collections.ArrayList
$ws = New-Object -ComObject WScript.Shell
foreach ($d in @("$env:ProgramData\\Microsoft\\Windows\\Start Menu\\Programs","$env:APPDATA\\Microsoft\\Windows\\Start Menu\\Programs")) {
  Get-ChildItem -LiteralPath $d -Recurse -Filter *.lnk | ForEach-Object {
    $s = $ws.CreateShortcut($_.FullName)
    [void]$out.Add([pscustomobject]@{ name=$_.BaseName; source='menu-iniciar'; lnk=$_.FullName; exe=$s.TargetPath })
  }
}
Get-StartApps | ForEach-Object { [void]$out.Add([pscustomobject]@{ name=$_.Name; source='start-apps'; appId=$_.AppID }) }
foreach ($h in 'HKCU','HKLM') {
  Get-ItemProperty "$($h):\\Software\\Microsoft\\Windows\\CurrentVersion\\App Paths\\*" | ForEach-Object {
    if ($_.'(default)') { [void]$out.Add([pscustomobject]@{ name=[IO.Path]::GetFileNameWithoutExtension($_.PSChildName); source='app-paths'; exe=$_.'(default)' }) }
  }
}
$out | ConvertTo-Json -Compress -Depth 3
`;

let _cache = { at: 0, index: null };

export function listInstalledApps({ force = false, ttlMs = 600_000 } = {}) {
  if (!force && _cache.index && Date.now() - _cache.at < ttlMs) return Promise.resolve(_cache.index);
  return new Promise((resolve, reject) => {
    execFile('powershell', ['-NoProfile', '-NonInteractive', '-Command', PS_DISCOVER], { windowsHide: true, timeout: 30_000, maxBuffer: 16 * 1024 * 1024 }, (err, stdout) => {
      if (err) return reject(new Error(`não consegui listar os programas instalados: ${err.message}`));
      try {
        const arr = [].concat(JSON.parse(stdout || '[]'));
        const index = mergeIndex(arr.map((e) => ({ ...e, exe: (e.exe || '').replace(/^"|"$/g, '') || undefined })));
        _cache = { at: Date.now(), index };
        resolve(index);
      } catch (e) {
        reject(new Error(`resposta inesperada ao listar programas: ${e.message}`));
      }
    });
  });
}

// ── abrir + verificar ──────────────────────────────────────────────────────────
function processPids(imageName) {
  return new Promise((resolve) => {
    execFile('tasklist', ['/FO', 'CSV', '/NH', '/FI', `IMAGENAME eq ${imageName}`], { windowsHide: true, timeout: 8000 }, (err, out) => {
      if (err) return resolve([]);
      resolve([...out.matchAll(/^"[^"]+","(\d+)"/gm)].map((m) => Number(m[1])));
    });
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Abre a entrada e diz a VERDADE sobre o resultado.
 * @returns {{ enviado: boolean, verificado: boolean, ja_estava_aberto?: boolean, processo?: string, pids?: number[], novos?: number[], como: string, aviso?: string }}
 */
export async function launchEntry(entry, { file } = {}) {
  const exe = entry.exe && /\.exe$/i.test(entry.exe) && existsSync(entry.exe) ? entry.exe : null;
  const image = exe ? basename(exe) : null;
  const before = image ? await processPids(image) : [];

  let como;
  try {
    if (exe) {
      const args = file ? [file] : [];
      spawn(exe, args, { detached: true, stdio: 'ignore', windowsHide: false }).unref();
      como = `executável ${exe}`;
    } else if (entry.lnk && existsSync(entry.lnk)) {
      spawn('explorer.exe', [entry.lnk], { detached: true, stdio: 'ignore' }).unref();
      como = `atalho ${entry.lnk}`;
    } else if (entry.appId) {
      spawn('explorer.exe', [`shell:AppsFolder\\${entry.appId}`], { detached: true, stdio: 'ignore' }).unref();
      como = `app do Menu Iniciar (${entry.appId})`;
    } else {
      return { enviado: false, verificado: false, como: 'nenhum meio de abrir encontrado', aviso: 'a entrada do índice não tem executável, atalho nem AppID' };
    }
  } catch (e) {
    return { enviado: false, verificado: false, como: como || 'spawn', aviso: e.message };
  }

  if (!image) {
    return { enviado: true, verificado: false, como, aviso: 'app da Loja/atalho: o comando de abertura foi enviado, mas não consigo confirmar a janela' };
  }
  // Confirma o processo (até ~7 s)
  for (let i = 0; i < 14; i++) {
    await sleep(500);
    const now = await processPids(image);
    if (now.length && (now.some((p) => !before.includes(p)) || before.length)) {
      return { enviado: true, verificado: true, ja_estava_aberto: before.length > 0 && now.every((p) => before.includes(p)), processo: image, pids: now.slice(0, 5), novos: now.filter((p) => !before.includes(p)), como };
    }
  }
  return { enviado: true, verificado: false, processo: image, como, aviso: `enviei o comando, mas o processo ${image} não apareceu em 7 s` };
}

export const isExecutableFile = (p) => extname(String(p || '')).toLowerCase() === '.exe';
