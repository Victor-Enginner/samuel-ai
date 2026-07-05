// Sprint 6 - modo produtor de canal dark
import { existsSync, mkdtempSync, readFileSync } from 'fs';
import { join } from 'path';
import os from 'os';
import { loadEnv } from '../src/utils/env.js';
import { initMemory } from '../src/memory/index.js';
import { loadTools } from '../src/tools/loader.js';
import { executeTool } from '../src/tools/executor.js';

loadEnv();
await initMemory();

const tmp = mkdtempSync(join(os.tmpdir(), 'samuel-sprint6-'));
const tools = await loadTools();

let fail = 0;
const check = (ok, desc) => {
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${desc}`);
  if (!ok) fail++;
};

const ideas = await executeTool('canal_dark_gerar_ideias', {
  nicho: 'tecnologia misteriosa',
  quantidade: 8,
  plataforma: 'shorts',
}, tools);

check(ideas?.success === true, 'gera ideias com sucesso');
check(ideas?.ideias?.length === 8, 'respeita quantidade de ideias');
check(ideas.ideias.every(i => i.titulo && i.gancho && i.promessa), 'ideias sao estruturadas');

const pack = await executeTool('canal_dark_criar_pacote_video', {
  tema: ideas.ideias[0].titulo,
  duracao_segundos: 75,
  nicho: 'tecnologia misteriosa',
  estilo: 'documentario tenso',
  plataforma: 'shorts',
  output_dir: tmp,
  abrir_pasta: false,
  abrir_capcut: false,
}, tools);

check(pack?.success === true, 'cria pacote a partir de ideia');
check(existsSync(join(pack.folder, 'ideias_nicho.md')), 'pacote inclui ideias_nicho.md');
check(existsSync(join(pack.folder, 'capcut_import_order.txt')), 'pacote inclui ordem de importacao');
check(existsSync(join(pack.folder, 'assets', 'README.md')), 'pacote inclui README de assets');

const status = JSON.parse(readFileSync(join(pack.folder, 'producao_status.json'), 'utf8'));
check(status.status === 'pacote_criado', 'status inicial correto');
check(status.checklist.assets_gerados === false, 'status deixa assets pendentes');
check(status.checklist.publicado === false, 'status deixa publicacao pendente');

console.log(fail === 0 ? '\nTODOS OS TESTES PASSARAM' : `\n${fail} FALHAS`);
process.exit(fail === 0 ? 0 : 1);
