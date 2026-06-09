/**
 * Tool: skill_list
 * Lista todas as skills disponíveis (nativas + criadas pelo usuário)
 */

import { readdirSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));

export default {
  name: 'skill_list',
  description: 'Lista todas as skills (ferramentas) disponíveis no assistente, incluindo as criadas pelo usuário',
  parameters: {
    type: 'object',
    properties: {},
    required: [],
  },

  async execute() {
    const nativeDir = join(__dirname, '../native');
    const userDir = join(__dirname, '../user-tools');

    const nativeSkills = existsSync(nativeDir)
      ? readdirSync(nativeDir).filter(f => f.endsWith('.js')).map(f => f.replace('.js', ''))
      : [];

    const userSkills = existsSync(userDir)
      ? readdirSync(userDir).filter(f => f.endsWith('.js')).map(f => f.replace('.js', ''))
      : [];

    return {
      native: nativeSkills,
      user_created: userSkills,
      total: nativeSkills.length + userSkills.length,
      message: userSkills.length === 0
        ? `${nativeSkills.length} skills nativas. Nenhuma skill criada por você ainda. Peça: "cria uma skill que..."`
        : `${nativeSkills.length} skills nativas + ${userSkills.length} skills suas: ${userSkills.join(', ')}`,
    };
  },
};
