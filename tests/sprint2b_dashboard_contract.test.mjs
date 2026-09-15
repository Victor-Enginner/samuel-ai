import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');

test('aba IA contém os indicadores essenciais em linguagem de usuário', () => {
  for (const id of [
    'tab-ia', 'aiAvailable', 'aiCallsToday', 'aiTextToday', 'aiCostToday',
    'aiDailyBudgetText', 'aiMonthlyBudgetText', 'aiServiceTable', 'aiRoutes',
  ]) assert.match(html, new RegExp(`id=["']${id}["']`), `faltando #${id}`);
  assert.match(html, /SERVIÇOS DE INTELIGÊNCIA/);
  assert.match(html, /CUSTO CONHECIDO/);
  assert.doesNotMatch(html, /API[_ ]?KEY|Authorization/i);
});

test('painel consulta somente o endpoint autenticado e atualiza automaticamente', () => {
  assert.match(app, /fetch\('\/api\/providers'\)/);
  assert.match(app, /setInterval\(loadAIDashboard, 10000\)/);
  assert.match(app, /openSettings\('ia'\)/);
  assert.match(app, /function safeHtml/);
});

test('layout possui estados de disponibilidade, orçamento e responsividade', () => {
  assert.match(css, /\.ai-service-dot\.online/);
  assert.match(css, /\.ai-meter-fill\.warning/);
  assert.match(css, /\.ai-meter-fill\.exceeded/);
  assert.match(css, /@media \(max-width: 700px\)/);
});
