/**
 * Sprint 24 — catálogo public-apis: parser, busca, filtro sem chave, teste de disponibilidade (servidor simulado).
 * node --env-file=.env --test --test-force-exit tests/sprint24_apis_catalogo.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseReadme } from '../scripts/build_public_apis_catalog.mjs';
import { buscarApis } from '../src/tools/native/apis_publicas_catalogo.js';
import tool from '../src/tools/native/apis_publicas_catalogo.js';

const MD = `# x
### Animals
API | Description | Auth | HTTPS | CORS |
|:---|:---|:---|:---|:---|
| [Dogs](https://dog.ceo/) | Cachorros e raças | No | Yes | Yes |
| [CatKey](https://cat.example/) | Gatos | \`apiKey\` | Yes | No |
### Weather
| [Chuva](http://chuva.example/) | Previsão | No | No | Unknown |
`;

test('parser: categoria, auth, https e ignora cabeçalhos', () => {
  const a = parseReadme(MD);
  assert.equal(a.length, 3);
  assert.deepEqual(a.map((x) => x.categoria), ['Animals', 'Animals', 'Weather']);
  assert.equal(a[1].auth, 'apiKey');
  assert.equal(a[0].https, true);
  assert.equal(a[2].https, false);
});

test('busca: termo, categoria, sem_chave, acentos', () => {
  const base = { apis: parseReadme(MD) };
  assert.deepEqual(buscarApis({ termo: 'cachorros' }, base).map((x) => x.nome), ['Dogs']);
  assert.deepEqual(buscarApis({ categoria: 'animals', sem_chave: true }, base).map((x) => x.nome), ['Dogs']);
  assert.equal(buscarApis({ termo: 'previsao' }, base).length, 1);
  assert.equal(buscarApis({ termo: 'inexistente-xyz' }, base).length, 0);
});

test('catálogo real: tem milhares de APIs, categorias e a ferramenta recusa nome desconhecido', async () => {
  const c = await tool.execute({ action: 'categorias' });
  assert.ok(c.sucesso && c.total_apis > 1000 && c.categorias.length > 30, JSON.stringify(c).slice(0, 120));
  const b = await tool.execute({ action: 'buscar', termo: 'weather', sem_chave: true, limite: 5 });
  assert.ok(b.resultados.length > 0 && b.resultados.every((r) => /^no$/i.test(r.auth)));
  const x = await tool.execute({ action: 'testar', nome: 'zzz-inexistente' });
  assert.equal(x.sucesso, false);
});
