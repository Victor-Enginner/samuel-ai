/**
 * Tool: skill_create
 * Cria uma nova skill dinamicamente usando o LLM
 * A skill gerada é um arquivo .js salvo em user-tools/
 */

import { writeFileSync, existsSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { callLLMText } from '../../llm/router.js';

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

Responda APENAS com o código JavaScript da função execute (o corpo interno, sem async execute(args) { }),
o JSON Schema dos parâmetros, e uma descrição curta.

Formato da resposta (JSON):
{
  "name": "nome_da_skill",
  "description": "descrição em português",
  "parameters": { "type": "object", "properties": {}, "required": [] },
  "code": "// código da função execute aqui\\nconst { exec } = await import('child_process');\\n..."
}`;

export default {
  name: 'skill_create',
  description: 'Cria uma nova skill personalizada. O LLM gera o código JavaScript e salva em user-tools/. Exemplo: "cria uma skill que tira screenshot"',
  parameters: {
    type: 'object',
    properties: {
      task: {
        type: 'string',
        description: 'Descrição do que a skill deve fazer. Seja específico.',
      },
      name: {
        type: 'string',
        description: 'Nome da skill em snake_case (opcional — será gerado automaticamente se omitido)',
      },
    },
    required: ['task'],
  },

  async execute({ task, name: suggestedName }) {
    if (!task) return { error: 'Descreva o que a skill deve fazer.' };

    // Garante que o diretório existe
    if (!existsSync(USER_TOOLS_DIR)) {
      mkdirSync(USER_TOOLS_DIR, { recursive: true });
    }

    try {
      // Gera a skill via LLM
      const prompt = GENERATION_PROMPT.replace('{{TASK}}', task);
      const rawResponse = await callLLMText(prompt);

      // Extrai o JSON da resposta
      const jsonMatch = rawResponse.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        return { error: 'O LLM não gerou o formato esperado. Tente novamente com uma descrição mais clara.' };
      }

      let skillData;
      try {
        skillData = JSON.parse(jsonMatch[0]);
      } catch {
        return { error: 'Erro ao processar o código gerado. Tente novamente.' };
      }

      const skillName = suggestedName || skillData.name || `skill_${Date.now()}`;
      const safeSkillName = skillName.replace(/[^a-z0-9_]/gi, '_').toLowerCase();

      // Monta o arquivo da skill
      const skillCode = SKILL_TEMPLATE
        .replace(/{{NAME}}/g, safeSkillName)
        .replace('{{DESCRIPTION}}', skillData.description || task)
        .replace('{{PARAMETERS}}', JSON.stringify(skillData.parameters || { type: 'object', properties: {} }, null, 2))
        .replace('{{CODE}}', skillData.code || '    return { success: true, message: "Executado." };');

      // Salva o arquivo
      const filePath = join(USER_TOOLS_DIR, `${safeSkillName}.js`);
      writeFileSync(filePath, skillCode, 'utf-8');

      return {
        success: true,
        name: safeSkillName,
        description: skillData.description,
        path: filePath,
        message: `✨ Skill "${safeSkillName}" criada com sucesso! Reinicie o servidor para ativá-la, ou peça: "recarrega as skills".`,
      };
    } catch (err) {
      return { error: `Erro ao criar skill: ${err.message}` };
    }
  },
};
