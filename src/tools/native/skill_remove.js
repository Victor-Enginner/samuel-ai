/**
 * Tool: skill_remove
 * Remove uma skill criada pelo usuário
 */

import { unlinkSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));

export default {
  name: 'skill_remove',
  description: 'Remove uma skill criada pelo usuário. Só remove skills de user-tools, não as nativas.',
  parameters: {
    type: 'object',
    properties: {
      name: {
        type: 'string',
        description: 'Nome da skill para remover (sem .js)',
      },
    },
    required: ['name'],
  },

  async execute({ name }) {
    if (!name) return { error: 'Forneça o nome da skill.' };

    const skillPath = join(__dirname, '../user-tools', `${name}.js`);

    if (!existsSync(skillPath)) {
      return { error: `Skill "${name}" não encontrada. Use skill_list para ver as skills disponíveis.` };
    }

    try {
      unlinkSync(skillPath);
      return { success: true, message: `Skill "${name}" removida com sucesso.` };
    } catch (err) {
      return { error: `Erro ao remover skill: ${err.message}` };
    }
  },
};
