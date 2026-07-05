/**
 * Tool: skill_create
 * Cria OU edita uma skill dinamicamente usando o LLM.
 * A skill gerada é um arquivo .js salvo em user-tools/.
 * Antes de salvar: valida a sintaxe com Node.js --check.
 */

import { writeFileSync, readFileSync, existsSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { exec } from 'child_process';
import { promisify } from 'util';
import { callLLMText } from '../../llm/router.js';

const execAsync = promisify(exec);

const __dirname = dirname(fileURLToPath(import.meta.url));
const USER_TOOLS_DIR = join(__dirname, '../user-tools');

const SKILL_TEMPLATE = `/**
 * Skill: {{NAME}}
 * {{DESCRIPTION}}
 * Criada automaticamente pelo Samuel AI
 */

export default {
  name: '{{NAME}}',
  description: '{{DESCRIPTION}}',
  parameters: {{PARAMETERS}},

  async execute(args) {
    {{CODE}}
  },
};
`;

const GENERATION_PROMPT = `Você é um gerador de skills para um assistente de IA local rodando no Windows com Node.js 20+.

Crie uma skill JavaScript com o formato exato abaixo.
A skill deve ser funcional, segura e usar apenas módulos nativos do Node.js (os, fs, child_process, path, url, util, http, https, crypto).
NÃO use módulos externos (npm). NÃO use require(), use import nativo do Node.

Formato da skill:
- name: nome snake_case da skill
- description: descrição em português do que faz
- parameters: JSON Schema dos parâmetros (type object)
- execute: função async que recebe {args} e retorna { success, message } ou { error }

Tarefa: {{TASK}}

Responda APENAS com JSON válido, sem comentários antes ou depois. Formato exato:
{
  "name": "nome_da_skill",
  "description": "descrição em português",
  "parameters": { "type": "object", "properties": {}, "required": [] },
  "code": "// código da função execute aqui\\nconst { exec } = await import('child_process');\\n..."
}`;

const EDIT_PROMPT = `Você é um editor de skills para um assistente de IA local rodando no Windows com Node.js 20+.

Edite a skill abaixo conforme a instrução. Mantenha o formato exato.
Use apenas módulos nativos do Node.js. NÃO use require().

SKILL ATUAL (arquivo completo):
{{CURRENT_CODE}}

INSTRUÇÃO DE EDIÇÃO: {{EDIT_TASK}}

Responda APENAS com o arquivo JavaScript completo editado, sem explicações, sem markdown, sem backticks.`;

/** Valida sintaxe JS com node --check. Retorna { ok, error } */
async function validateSyntax(code) {
  const tmpPath = join(USER_TOOLS_DIR, `__syntax_check_${Date.now()}.mjs`);
  try {
    writeFileSync(tmpPath, code, 'utf-8');
    await execAsync(`node --input-type=module --check < "${tmpPath}"`, { timeout: 8000, shell: true });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.stderr?.trim()?.slice(0, 200) || err.message?.slice(0, 200) };
  } finally {
    try { const { unlinkSync } = await import('fs'); unlinkSync(tmpPath); } catch { /* ok */ }
  }
}

export default {
  name: 'skill_create',
  description: 'Cria ou edita uma skill personalizada. O LLM gera/modifica o código JS, valida a sintaxe e salva em user-tools/. Para editar: passe edit=true e name da skill existente.',
  parameters: {
    type: 'object',
    properties: {
      task: {
        type: 'string',
        description: 'Descrição do que a skill deve fazer (criação) ou o que mudar (edição). Seja específico.',
      },
      name: {
        type: 'string',
        description: 'Nome da skill em snake_case. Na edição, é obrigatório.',
      },
      edit: {
        type: 'boolean',
        description: 'true = edita skill existente; false/omitido = cria nova',
      },
    },
    required: ['task'],
  },

  async execute({ task, name: suggestedName, edit: isEdit }) {
    if (!task) return { error: 'Descreva o que a skill deve fazer.' };

    if (!existsSync(USER_TOOLS_DIR)) mkdirSync(USER_TOOLS_DIR, { recursive: true });

    // ── MODO EDIÇÃO ──────────────────────────────────────────────────────────
    if (isEdit) {
      if (!suggestedName) return { error: 'Informe o nome da skill a editar (parâmetro name).' };

      const safeN   = suggestedName.replace(/[^a-z0-9_]/gi, '_').toLowerCase();
      const filePath = join(USER_TOOLS_DIR, `${safeN}.js`);
      if (!existsSync(filePath)) return { error: `Skill "${safeN}" não encontrada em user-tools/.` };

      const currentCode = readFileSync(filePath, 'utf-8');
      const prompt = EDIT_PROMPT
        .replace('{{CURRENT_CODE}}', currentCode)
        .replace('{{EDIT_TASK}}', task);

      let editedCode;
      try {
        editedCode = (await callLLMText(prompt, '', 2048))
          .replace(/^```(?:javascript|js)?\s*/i, '')
          .replace(/^```\s*/,                    '')
          .replace(/```\s*$/,                    '')
          .trim();
      } catch (err) {
        return { error: `LLM falhou ao editar: ${err.message?.slice(0, 80)}` };
      }

      // Valida sintaxe antes de sobrescrever
      const check = await validateSyntax(editedCode);
      if (!check.ok) return { error: `Código editado tem erro de sintaxe: ${check.error}` };

      // Backup do original
      writeFileSync(filePath + '.bak', currentCode, 'utf-8');
      writeFileSync(filePath, editedCode, 'utf-8');

      return {
        success: true,
        name: safeN,
        path: filePath,
        message: `Skill "${safeN}" editada com sucesso. Reinicie o servidor ou peça "recarrega as skills".`,
      };
    }

    // ── MODO CRIAÇÃO ─────────────────────────────────────────────────────────
    try {
      const prompt      = GENERATION_PROMPT.replace('{{TASK}}', task);
      const rawResponse = await callLLMText(prompt, '', 2048);

      // Extrai JSON — ignora texto antes/depois do bloco
      const jsonMatch = rawResponse.match(/\{[\s\S]*\}/);
      if (!jsonMatch) return { error: 'O LLM não retornou JSON válido. Tente uma descrição mais simples.' };

      let skillData;
      try { skillData = JSON.parse(jsonMatch[0]); }
      catch { return { error: 'Erro ao parsear JSON do LLM. Tente novamente.' }; }

      const skillName     = suggestedName || skillData.name || `skill_${Date.now()}`;
      const safeSkillName = skillName.replace(/[^a-z0-9_]/gi, '_').toLowerCase();
      const skillCode     = SKILL_TEMPLATE
        .replace(/{{NAME}}/g,    safeSkillName)
        .replace('{{DESCRIPTION}}', skillData.description || task)
        .replace('{{PARAMETERS}}',  JSON.stringify(skillData.parameters || { type: 'object', properties: {} }, null, 2))
        .replace('{{CODE}}',        skillData.code || '    return { success: true, message: "Executado." };');

      // Valida sintaxe antes de salvar
      const check = await validateSyntax(skillCode);
      if (!check.ok) {
        return { error: `Código gerado tem erro de sintaxe: ${check.error}. Tente novamente com mais detalhes.` };
      }

      const filePath = join(USER_TOOLS_DIR, `${safeSkillName}.js`);
      writeFileSync(filePath, skillCode, 'utf-8');

      return {
        success: true,
        name: safeSkillName,
        description: skillData.description,
        path: filePath,
        message: `Skill "${safeSkillName}" criada e validada. Reinicie o servidor ou peça "recarrega as skills".`,
      };
    } catch (err) {
      return { error: `Erro ao criar skill: ${err.message?.slice(0, 120)}` };
    }
  },
};
