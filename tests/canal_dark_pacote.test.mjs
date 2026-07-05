// Teste da tool canal_dark_criar_pacote_video
import { existsSync, mkdtempSync, readFileSync } from 'fs';
import { join } from 'path';
import os from 'os';
import { loadTools } from '../src/tools/loader.js';
import { executeTool } from '../src/tools/executor.js';

const tmp = mkdtempSync(join(os.tmpdir(), 'samuel-canal-dark-'));
const tools = await loadTools();

let fail = 0;
const check = (ok, desc) => {
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${desc}`);
  if (!ok) fail++;
};

const tool = tools.find(t => t.name === 'canal_dark_criar_pacote_video');
check(!!tool, 'tool carregada pelo loader');

const result = await executeTool('canal_dark_criar_pacote_video', {
  tema: '5 descobertas assustadoras no oceano',
  duracao_segundos: 60,
  estilo: 'documentario tenso',
  plataforma: 'shorts',
  output_dir: tmp,
}, tools);

check(result?.success === true, 'execucao retornou sucesso');
check(result?.folder && existsSync(result.folder), 'pasta do pacote criada');

const expected = [
  'roteiro.md',
  'cenas.json',
  'ideias_nicho.md',
  'prompts_imagens.md',
  'narracao.txt',
  'legendas.srt',
  'titulo_descricao_tags.md',
  'checklist_capcut.md',
  'capcut_import_order.txt',
  'producao_status.json',
  'README.md',
];

for (const file of expected) {
  check(existsSync(join(result.folder, file)), `${file} criado`);
}

const roteiro = readFileSync(join(result.folder, 'roteiro.md'), 'utf8');
check(roteiro.includes('5 descobertas assustadoras no oceano'), 'roteiro contem o tema');

const cenas = JSON.parse(readFileSync(join(result.folder, 'cenas.json'), 'utf8'));
check(Array.isArray(cenas.scenes) && cenas.scenes.length >= 6, 'cenas.json contem cenas');

const status = JSON.parse(readFileSync(join(result.folder, 'producao_status.json'), 'utf8'));
check(status.checklist?.roteiro === true && status.checklist?.editado_capcut === false, 'status de producao criado');

console.log(fail === 0 ? '\nTODOS OS TESTES PASSARAM' : `\n${fail} FALHAS`);
process.exit(fail === 0 ? 0 : 1);
