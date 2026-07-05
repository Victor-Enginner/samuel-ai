/**
 * Wake Word Manager — Inicia/para o processo Python de detecção
 * e propaga o evento para os clientes WebSocket conectados.
 */

import { spawn }         from 'child_process';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PY_SCRIPT = join(__dirname, 'wakeword.py');

let _proc      = null;
let _broadcast = null;   // função injetada pelo server.js

export function setWakeWordBroadcast(fn) {
  _broadcast = fn;
}

export function startWakeWord(port = 5070) {
  if (_proc) return;

  // Verifica se openwakeword está disponível antes de tentar
  import('child_process').then(({ execSync }) => {
    try {
      execSync('py -c "import openwakeword"', { stdio: 'ignore' });
    } catch {
      console.log('[WakeWord] openwakeword não instalado — wake word desativado');
      console.log('[WakeWord] Para ativar: pip install openwakeword pyaudio');
      return;
    }

    _proc = spawn('py', [PY_SCRIPT, '--port', String(port)], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    _proc.stdout.on('data', (data) => {
      const line = data.toString().trim();
      console.log(`[WakeWord] ${line}`);
      if (line.includes('Detectado') && _broadcast) {
        _broadcast({ type: 'wakeword', detected: true });
      }
    });

    _proc.stderr.on('data', (data) => {
      console.warn('[WakeWord] stderr:', data.toString().trim().slice(0, 120));
    });

    _proc.on('exit', (code) => {
      console.log(`[WakeWord] Processo encerrado (code ${code})`);
      _proc = null;
    });

    console.log('[WakeWord] Processo iniciado — aguardando palavra "Samuel"');
  });
}

export function stopWakeWord() {
  if (_proc) {
    _proc.kill();
    _proc = null;
    console.log('[WakeWord] Processo parado');
  }
}

export function isRunning() {
  return !!_proc;
}
