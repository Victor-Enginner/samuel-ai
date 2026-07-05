import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const read = (file) => readFileSync(resolve(root, file), 'utf8');

const gitignore = read('.gitignore');
for (const pattern of ['Videos/', 'debug_*', 'scratch_*', '*.pyc', '__pycache__/']) {
  assert.ok(gitignore.includes(pattern), `.gitignore deve proteger ${pattern}`);
}

const index = read('public/index.html');
assert.ok(index.includes('id="modeChip"'), 'header deve expor chip de modo');
assert.ok(index.includes('id="panelModes"'), 'sidebar deve expor painel de modos');
assert.ok(index.includes('data-tab="modes"'), 'sidebar deve ter aba MODOS');

const app = read('public/app.js');
assert.ok(app.includes('async function updateModeChip'), 'app deve atualizar chip de modo');
assert.ok(app.includes('async function loadModesPanel'), 'app deve carregar lista de modos');
assert.ok(app.includes('/api/modes?sessionId='), 'app deve usar API de modos por sessao');
assert.ok(app.includes('window.setSamuelMode = setOperationMode'), 'UI deve conseguir alterar modo');

const style = read('public/style.css');
assert.ok(style.includes('.mode-chip'), 'CSS deve estilizar chip de modo');
assert.ok(style.includes('.mode-item'), 'CSS deve estilizar itens de modo');
assert.ok(style.includes('.mode-exit-btn'), 'CSS deve estilizar saida para chat normal');

console.log('Sprint 13 consolidation OK');
