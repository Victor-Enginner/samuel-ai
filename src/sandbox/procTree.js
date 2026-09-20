/**
 * Controle da ÁRVORE de processos do agente (Windows/POSIX): matar tudo e medir memória.
 *
 * Por que árvore? O agente dispara shells, npm, testes… Matar só o PID raiz deixaria netos órfãos consumindo
 * CPU depois do timeout. `taskkill /T` derruba a árvore inteira.
 * Memória: Node não tem Job Objects nativos; então um watchdog mede o working set somado da árvore
 * (1 consulta CIM a cada poucos segundos) e mata se passar do teto. É "limite por polling", não cgroup:
 * um pico entre duas medições pode passar. Suficiente para runaway de memória; não é isolamento rígido.
 */
import { execFile } from 'node:child_process';

const IS_WIN = process.platform === 'win32';

/** Mata o processo e todos os descendentes. Nunca lança. */
export function killTree(pid) {
  return new Promise((resolve) => {
    if (!pid) return resolve(false);
    if (IS_WIN) {
      execFile('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, () => resolve(true));
    } else {
      try {
        process.kill(-pid, 'SIGKILL'); // grupo (o runner usa detached no POSIX)
      } catch {
        try {
          process.kill(pid, 'SIGKILL');
        } catch {
          /* já morreu */
        }
      }
      resolve(true);
    }
  });
}

/** Soma pares pid→{ppid, bytes} a partir de `root` (BFS). Pura, testável. */
export function sumTree(procs, rootPid) {
  const kids = new Map();
  for (const p of procs) {
    if (!kids.has(p.ppid)) kids.set(p.ppid, []);
    kids.get(p.ppid).push(p);
  }
  const byPid = new Map(procs.map((p) => [p.pid, p]));
  let total = byPid.get(rootPid)?.bytes || 0;
  const seen = new Set([rootPid]);
  const queue = [rootPid];
  while (queue.length) {
    const cur = queue.shift();
    for (const k of kids.get(cur) || []) {
      if (seen.has(k.pid)) continue;
      seen.add(k.pid);
      total += k.bytes || 0;
      queue.push(k.pid);
    }
  }
  return total;
}

/** Memória (MB) da árvore de `rootPid`, ou null se não deu para medir. */
export function treeMemoryMB(rootPid) {
  return new Promise((resolve) => {
    const done = (v) => resolve(v);
    if (IS_WIN) {
      const ps = 'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,WorkingSetSize | ConvertTo-Json -Compress';
      execFile('powershell', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true, timeout: 8000, maxBuffer: 8 * 1024 * 1024 }, (err, out) => {
        if (err) return done(null);
        try {
          const arr = [].concat(JSON.parse(out));
          const procs = arr.map((r) => ({ pid: r.ProcessId, ppid: r.ParentProcessId, bytes: Number(r.WorkingSetSize) || 0 }));
          done(Math.round(sumTree(procs, rootPid) / 1024 / 1024));
        } catch {
          done(null);
        }
      });
    } else {
      execFile('ps', ['-eo', 'pid,ppid,rss'], { timeout: 5000 }, (err, out) => {
        if (err) return done(null);
        const procs = out.trim().split('\n').slice(1).map((l) => {
          const [pid, ppid, rss] = l.trim().split(/\s+/).map(Number);
          return { pid, ppid, bytes: (rss || 0) * 1024 };
        });
        done(Math.round(sumTree(procs, rootPid) / 1024 / 1024));
      });
    }
  });
}
