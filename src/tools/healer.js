/**
 * Self-Healing Skills — Kerneo Cap. 10
 *
 * Quando uma python_skill falha com erro repetido, o LLM lê o código atual,
 * analisa o erro e reescreve o arquivo .py. A skill é re-executada automaticamente.
 *
 * Fluxo:
 *   tool falha (todas retries) → healer lê código → LLM reescreve → salva → re-executa
 *   sucesso → log "auto-corrigida"  |  falha → erro final para o usuário
 */

import { readFileSync, writeFileSync, existsSync } from 'fs';
import { join, dirname }                           from 'path';
import { fileURLToPath }                           from 'url';
import { exec }                                    from 'child_process';
import { promisify }                               from 'util';
import { callLLMText }                             from '../llm/router.js';

const execAsync  = promisify(exec);
const __dirname  = dirname(fileURLToPath(import.meta.url));
const SKILLS_DIR = join(__dirname, 'python-skills');

const HEAL_PROMPT = `Você é um especialista em Python rodando no Windows. Uma skill Python falhou com o erro abaixo.
Analise o código, identifique a causa raiz e reescreva o script corrigido.

REGRAS OBRIGATÓRIAS:
- O script deve importar _base no início exato: sys.path.insert(0, os.path.dirname(__file__)); from _base import ok, err
- Retorne APENAS o código Python completo e funcional, sem explicações, sem markdown, sem backticks
- Use apenas bibliotecas padrão do Python (os, sys, subprocess, json, shutil, etc.)
- No Windows, prefira subprocess/PowerShell para operações de sistema

SKILL: {skillName}
ERRO: {error}

CÓDIGO ATUAL:
{code}

CÓDIGO CORRIGIDO (só o Python, nada mais):`;

/** Extrai o executável Python disponível no sistema */
async function findPython() {
  for (const cmd of ['python', 'py', 'python3']) {
    try { await execAsync(`${cmd} --version`); return cmd; } catch { /* continua */ }
  }
  return null;
}

/** Re-executa um arquivo .py com os mesmos args do executor */
async function runSkillFile(skillPath, args = {}) {
  const pythonCmd = await findPython();
  if (!pythonCmd) throw new Error('Python não encontrado');

  const argsJson = JSON.stringify(args).replace(/"/g, '\\"');
  const { stdout, stderr } = await execAsync(
    `${pythonCmd} "${skillPath}" "${argsJson}"`,
    { timeout: 15000, shell: true }
  );

  if (stderr && !stdout) throw new Error(stderr.trim());

  try   { return JSON.parse(stdout.trim()); }
  catch { return { success: true, output: stdout.trim() }; }
}

/**
 * Tenta curar uma python_skill com falha.
 *
 * @param {string} skillName  - Nome da skill (ex: "cpu_usage")
 * @param {Object} args       - Argumentos originais da tool call
 * @param {string} errorMsg   - Mensagem de erro da tentativa anterior
 * @returns {{ result, healed: boolean }}
 */
export async function healSkill(skillName, args, errorMsg) {
  const skillPath = join(SKILLS_DIR, `${skillName}.py`);

  if (!existsSync(skillPath)) {
    return { result: { error: `Skill "${skillName}" não encontrada para auto-correção.` }, healed: false };
  }

  const currentCode = readFileSync(skillPath, 'utf-8');

  // Arquivos grandes não cabem na janela de geração — o LLM devolve código
  // TRUNCADO que falha no py_compile (e desperdiça uma chamada). Não tenta.
  const MAX_HEALABLE_CHARS = 6000;
  if (currentCode.length > MAX_HEALABLE_CHARS) {
    console.warn(`  [healer] skill "${skillName}" grande demais para auto-correção (${currentCode.length} chars) — pulando.`);
    return { result: { error: errorMsg }, healed: false };
  }

  console.log(`  [healer] 🩺 tentando auto-corrigir skill "${skillName}"...`);

  let fixedCode;
  try {
    const prompt = HEAL_PROMPT
      .replace('{skillName}', skillName)
      .replace('{error}', errorMsg.slice(0, 400))
      .replace('{code}', currentCode);

    const raw = await callLLMText(prompt, '', 2048);

    // Remove blocos de markdown caso o LLM os inclua por hábito
    fixedCode = raw
      .replace(/^```python\s*/i, '')
      .replace(/^```\s*/,         '')
      .replace(/```\s*$/,         '')
      .trim();

    if (!fixedCode || fixedCode.length < 10) {
      throw new Error('LLM retornou código vazio');
    }

    // Garante que sys.path.insert e _base estão presentes
    if (!fixedCode.includes('from _base import')) {
      const baseHeader = `import sys, os\nsys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))\nfrom _base import ok, err\n`;
      fixedCode = fixedCode.includes('import sys')
        ? fixedCode.replace(/^(import sys[^\n]*\n)/m, `$1sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))\nfrom _base import ok, err\n`)
        : baseHeader + fixedCode;
    } else if (!fixedCode.includes('sys.path.insert')) {
      fixedCode = fixedCode.replace(
        /^(.*from _base import.*\n)/m,
        `import sys, os\nsys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))\n$1`
      );
    }
  } catch (llmErr) {
    console.warn(`  [healer] LLM falhou ao gerar correção: ${llmErr.message}`);
    return { result: { error: errorMsg }, healed: false };
  }

  console.log(`  [healer] código gerado (primeiros 120 chars): ${fixedCode.slice(0, 120).replace(/\n/g, '↵')}`);

  // Faz backup do código original antes de sobrescrever
  const backupPath = skillPath + '.bak';
  writeFileSync(backupPath, currentCode, 'utf-8');

  // Valida sintaxe antes de salvar — evita quebrar a skill com código inválido
  const pythonCmd = await findPython();
  if (pythonCmd) {
    try {
      const tmpPath = skillPath + '.healing';
      writeFileSync(tmpPath, fixedCode, 'utf-8');
      await execAsync(`${pythonCmd} -m py_compile "${tmpPath}"`, { timeout: 8000 });
      // Sintaxe ok — promove o arquivo temporário
      const { renameSync } = await import('fs');
      renameSync(tmpPath, skillPath);
      console.log(`  [healer] 💾 sintaxe validada, skill salva.`);
    } catch (syntaxErr) {
      // Arquivo temp pode não existir se writeFileSync falhou antes
      try { const { unlinkSync } = await import('fs'); unlinkSync(skillPath + '.healing'); } catch { /* ok */ }
      console.warn(`  [healer] código gerado tem erro de sintaxe: ${syntaxErr.message?.slice(0, 80)}`);
      return { result: { error: `Auto-correção gerou código inválido: ${syntaxErr.message?.slice(0, 80)}` }, healed: false };
    }
  } else {
    // Sem Python para validar — salva diretamente
    writeFileSync(skillPath, fixedCode, 'utf-8');
    console.log(`  [healer] 💾 skill reescrita (sem validação de sintaxe).`);
  }

  console.log(`  [healer] 🔄 re-executando skill corrigida...`);

  // Tenta executar a versão corrigida
  try {
    const result = await runSkillFile(skillPath, args);
    console.log(`  [healer] ✅ skill "${skillName}" auto-corrigida com sucesso!`);
    return { result: { ...result, _healed: true }, healed: true };
  } catch (retryErr) {
    // Correção não funcionou — restaura backup
    writeFileSync(skillPath, currentCode, 'utf-8');
    console.warn(`  [healer] ❌ correção falhou, código original restaurado`);
    return { result: { error: `Falha mesmo após auto-correção: ${retryErr.message}` }, healed: false };
  }
}

/**
 * Verifica se uma tool call é elegível para self-healing.
 * Apenas python_skill com skill= que aponta para arquivo .py existente.
 */
export function isHealable(toolName, args) {
  if (toolName !== 'python_skill') return false;
  const skillName = args?.skill;
  if (!skillName) return false;
  return existsSync(join(SKILLS_DIR, `${skillName}.py`));
}
