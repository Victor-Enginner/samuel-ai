/**
 * Tool: modo_trabalho
 * Gerencia o Modo de Trabalho do Samuel AI (cadastrar, remover, listar e ativar sites/programas).
 * Salva as configurações em data/modo_trabalho.json.
 */

import { exec } from 'child_process';
import { promisify } from 'util';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const execAsync = promisify(exec);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const CONFIG_PATH = path.join(__dirname, '..', '..', '..', 'data', 'modo_trabalho.json');

function loadConfig() {
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
    }
  } catch (error) {
    console.error('  [modo_trabalho] Erro ao carregar modo_trabalho.json:', error.message);
  }
  return { sites: [] };
}

function saveConfig(config) {
  try {
    const dir = path.dirname(CONFIG_PATH);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2), 'utf8');
    return true;
  } catch (error) {
    console.error('  [modo_trabalho] Erro ao salvar modo_trabalho.json:', error.message);
    return false;
  }
}

export default {
  name: 'modo_trabalho',
  description: 'Gerencia o modo de trabalho do Samuel. Use esta ferramenta para adicionar sites (como github.com, youtube.com, etc.) ou programas ao modo de trabalho, remover itens cadastrados, listar os cadastrados, ou ativar/iniciar/rodar o modo de trabalho (abrindo todos os sites/programas de uma vez).',
  parameters: {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        description: 'Ação a ser executada no modo de trabalho: "adicionar" (cadastrar item), "remover" (excluir item), "listar" (exibir itens cadastrados), ou "ativar" (iniciar, rodar ou ativar o modo de trabalho abrindo todos os itens de uma vez).',
        enum: ['adicionar', 'remover', 'listar', 'ativar']
      },
      site: {
        type: 'string',
        description: 'Nome, domínio ou identificador do site/programa (ex: "github.com", "YouTube", "VS Code"). Obrigatório para as ações "adicionar" e "remover".'
      },
      url: {
        type: 'string',
        description: 'URL opcional do site (ex: "https://github.com") ou caminho/comando do executável.'
      },
      type: {
        type: 'string',
        description: 'Tipo do item: "url" para sites web, ou "programa" para IDEs e executáveis.',
        enum: ['url', 'programa']
      }
    },
    required: ['action']
  },

  async execute({ action, site, url, type }) {
    const acao = action;
    const tipo = type;
    const config = loadConfig();

    try {
      switch (acao) {
        case 'adicionar': {
          if (!site) return { error: 'O parâmetro "site" é obrigatório para adicionar.' };
          
          let cleanUrl = url || site;
          let detectTipo = tipo;
          
          if (!detectTipo) {
            if (cleanUrl.startsWith('http://') || cleanUrl.startsWith('https://') || (cleanUrl.includes('.') && !cleanUrl.endsWith('.exe'))) {
              detectTipo = 'url';
            } else {
              detectTipo = 'programa';
            }
          }

          // Adiciona protocolo se for url
          if (detectTipo === 'url' && !cleanUrl.startsWith('http://') && !cleanUrl.startsWith('https://')) {
            cleanUrl = 'https://' + cleanUrl;
          }

          // Evita duplicidade (compara por site ou url)
          const exists = config.sites.some(
            x => x.site.toLowerCase() === site.toLowerCase() || x.url.toLowerCase() === cleanUrl.toLowerCase()
          );

          if (exists) {
            return { success: true, message: `O item "${site}" já está cadastrado no modo de trabalho.` };
          }

          config.sites.push({ site, url: cleanUrl, tipo: detectTipo });
          saveConfig(config);
          return { success: true, message: `Item "${site}" (${detectTipo}) adicionado ao modo de trabalho.` };
        }

        case 'remover': {
          if (!site) return { error: 'O parâmetro "site" é obrigatório para remover.' };

          const initialLength = config.sites.length;
          config.sites = config.sites.filter(
            x => x.site.toLowerCase() !== site.toLowerCase() && x.url.toLowerCase() !== site.toLowerCase()
          );

          if (config.sites.length === initialLength) {
            return { success: false, message: `Item "${site}" não encontrado no modo de trabalho.` };
          }

          saveConfig(config);
          return { success: true, message: `Item "${site}" removido do modo de trabalho.` };
        }

        case 'listar': {
          return {
            success: true,
            sites: config.sites,
            message: config.sites.length === 0
              ? 'Nenhum site ou programa cadastrado no modo de trabalho.'
              : `Modo de trabalho tem ${config.sites.length} item(ns) cadastrado(s).`
          };
        }

        case 'ativar': {
          if (config.sites.length === 0) {
            return { success: false, message: 'O modo de trabalho está vazio. Adicione itens antes de ativá-lo.' };
          }

          const results = [];
          for (const item of config.sites) {
            try {
              if (item.tipo === 'url') {
                exec(`start "" "${item.url}"`);
                results.push(`URL: ${item.url} (aberta)`);
              } else {
                exec(`start "" "${item.url}"`);
                results.push(`Programa: ${item.url} (iniciado)`);
              }
            } catch (err) {
              results.push(`Erro ao iniciar "${item.site}": ${err.message}`);
            }
          }

          const openedList = config.sites.map(x => x.site).join(', ');
          return {
            success: true,
            results,
            message: `Modo de trabalho ativado com sucesso! Iniciando: ${openedList}.`
          };
        }

        default:
          return { error: `Ação "${acao}" não reconhecida.` };
      }
    } catch (error) {
      return { success: false, error: error.message };
    }
  }
};
