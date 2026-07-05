// Sprint 5 - navegador assistido com login humano
import { initMemory, memory, sessions } from '../src/memory/index.js';
import { loadEnv } from '../src/utils/env.js';
import { loadTools } from '../src/tools/loader.js';
import { executeTool } from '../src/tools/executor.js';
import {
  cancelAssistedLogin,
  continueAfterHumanLogin,
  getPendingAssistedLogin,
  listAssistedSites,
  resolveAssistedSite,
} from '../src/system/assistedBrowser.js';
import { getToolRisk } from '../src/tools/catalog.js';

loadEnv();
await initMemory();
const tools = await loadTools();

const sid = `s_test_${Date.now()}_sprint5`;
memory.clearSession(sid);

let fail = 0;
const check = (ok, desc) => {
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${desc}`);
  if (!ok) fail++;
};

const sites = listAssistedSites();
check(!!sites.imagem?.krea, 'lista Krea em imagem');
check(!!sites.publicacao?.youtube_studio, 'lista YouTube Studio em publicacao');

const krea = resolveAssistedSite('krea');
check(krea?.url === 'https://www.krea.ai', 'resolve site conhecido');

const custom = resolveAssistedSite('example.com');
check(custom?.url === 'https://example.com', 'resolve dominio customizado');

sessions.set(sid, 'assisted_browser_pending', {
  site: 'krea',
  url: 'https://www.krea.ai',
  category: 'imagem',
  objetivo: 'gerar imagens',
  createdAt: Date.now(),
  requiresHumanLogin: true,
});

const pending = getPendingAssistedLogin(sid);
check(pending?.site === 'krea', 'estado pendente salvo por sessao');

const status = await executeTool('navegador_assistido', { acao: 'status', session_id: sid }, tools);
check(status?.success === true && status?.pending?.site === 'krea', 'tool status mostra login pendente');

const cont = await executeTool('navegador_assistido', { acao: 'continuar', session_id: sid }, tools);
check(cont?.success === true && cont?.pending?.site === 'krea', 'continuar consome login pendente');
check(getPendingAssistedLogin(sid) === null, 'pendencia removida apos continuar');

const cancel = cancelAssistedLogin(sid);
check(cancel.success === true, 'cancelar sem pendencia nao quebra');

const invalid = await executeTool('navegador_assistido', { acao: 'abrir', session_id: sid }, tools);
check(!!invalid?.error, 'abrir sem site retorna erro claro');

check(getToolRisk('navegador_assistido', { acao: 'abrir', site: 'krea' }) === 'safe', 'abrir Krea e seguro');
check(getToolRisk('navegador_assistido', { acao: 'abrir', site: 'youtube_studio' }) === 'sensitive', 'abrir YouTube Studio e sensivel');

console.log(fail === 0 ? '\nTODOS OS TESTES PASSARAM' : `\n${fail} FALHAS`);
process.exit(fail === 0 ? 0 : 1);
