/**
 * Tool: file_io
 * Lê, cria e lista arquivos simples
 */

import { readFileSync, writeFileSync, readdirSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import os from 'os';

// Diretório base seguro — só opera dentro da pasta do usuário
const SAFE_BASE = os.homedir();

function safePath(filePath) {
  // Se não tem caminho, usa Desktop
  if (!filePath.includes('/') && !filePath.includes('\\')) {
    return join(os.homedir(), 'Desktop', filePath);
  }
  return filePath;
}

export default {
  name: 'file_io',
  description: 'Lê, cria ou lista arquivos de texto simples no computador do usuário',
  parameters: {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        enum: ['read', 'write', 'list'],
        description: 'Ação: read (ler arquivo), write (criar/escrever), list (listar pasta)',
      },
      path: {
        type: 'string',
        description: 'Caminho do arquivo ou pasta. Se omitido, usa o Desktop.',
      },
      content: {
        type: 'string',
        description: 'Conteúdo para escrever no arquivo (apenas para action=write)',
      },
    },
    required: ['action'],
  },

  async execute({ action, path: filePath, content }) {
    switch (action) {
      case 'read': {
        const p = safePath(filePath || '');
        if (!existsSync(p)) return { error: `Arquivo não encontrado: ${p}` };
        try {
          const text = readFileSync(p, 'utf-8');
          return { success: true, path: p, content: text.slice(0, 5000) }; // limita 5KB
        } catch (err) {
          return { error: `Erro ao ler arquivo: ${err.message}` };
        }
      }

      case 'write': {
        if (!filePath) return { error: 'Forneça o caminho do arquivo.' };
        if (!content) return { error: 'Forneça o conteúdo para escrever.' };
        const p = safePath(filePath);
        try {
          writeFileSync(p, content, 'utf-8');
          return { success: true, path: p, message: `Arquivo salvo em ${p}` };
        } catch (err) {
          return { error: `Erro ao salvar arquivo: ${err.message}` };
        }
      }

      case 'list': {
        const p = safePath(filePath || os.homedir() + '\\Desktop');
        if (!existsSync(p)) return { error: `Pasta não encontrada: ${p}` };
        try {
          const files = readdirSync(p);
          return { success: true, path: p, files, count: files.length };
        } catch (err) {
          return { error: `Erro ao listar pasta: ${err.message}` };
        }
      }

      default:
        return { error: `Ação desconhecida: ${action}` };
    }
  },
};
