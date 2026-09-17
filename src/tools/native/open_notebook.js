/**
 * Tool: open_notebook
 * Notebooks de IA com Open Notebook
 * 
 * Open Notebook é uma implementação open-source do Notebook LM
 * com mais flexibilidade e recursos
 * Site: https://www.open-notebook.ai
 * GitHub: https://github.com/lfnovo/open-notebook
 * 
 * Requisitos:
 * - Open Notebook deve estar rodando (local ou remoto)
 * - Configure OPEN_NOTEBOOK_URL no .env
 * - Configure OPEN_NOTEBOOK_API_KEY para autenticação
 */

import fetch from 'node-fetch';
import { exec, spawn } from 'child_process';
import { promisify } from 'util';
import { existsSync, mkdirSync, writeFileSync, readFileSync } from 'fs';
import { join } from 'path';

const execAsync = promisify(exec);

export default {
  name: 'open_notebook',
  description: 'Cria, edita e executa notebooks de IA usando Open Notebook. Permite interação com modelos de linguagem em ambiente de notebook colaborativo.',
  parameters: {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        description: 'Ação a ser executada',
        enum: [
          'create',            // Criar novo notebook
          'update',            // Atualizar notebook
          'delete',            // Deletar notebook
          'list',              // Listar notebooks
          'execute',           // Executar célula
          'execute_all',       // Executar todas as células
          'run_query',         // Executar query de IA
          'install',           // Instalar Open Notebook localmente
          'start',             // Iniciar servidor
          'stop',              // Parar servidor
          'check_status',      // Verificar status
        ],
        required: true,
      },
      
      // Parâmetros de notebook
      notebook_id: {
        type: 'string',
        description: 'ID do notebook',
      },
      notebook_name: {
        type: 'string',
        description: 'Nome do notebook',
      },
      
      // Parâmetros de célula
      cell_id: {
        type: 'string',
        description: 'ID da célula',
      },
      cell_type: {
        type: 'string',
        description: 'Tipo da célula',
        enum: ['code', 'markdown', 'text', 'ai'],
        default: 'ai',
      },
      content: {
        type: 'string',
        description: 'Conteúdo da célula ou do notebook',
      },
      
      // Parâmetros de execução
      model: {
        type: 'string',
        description: 'Modelo de IA a ser usado',
        default: 'openrouter/auto',
      },
      temperature: {
        type: 'number',
        description: 'Temperatura (0-2)',
        default: 0.7,
        minimum: 0,
        maximum: 2,
      },
      max_tokens: {
        type: 'number',
        description: 'Máximo de tokens',
        default: 1000,
      },
      
      // Query de IA
      query: {
        type: 'string',
        description: 'Query para executar no notebook',
      },
      context: {
        type: 'array',
        description: 'Contexto adicional (mensagens anteriores)',
        items: { type: 'string' },
      },
      
      // Configuração de servidor
      port: {
        type: 'number',
        description: 'Porta do servidor',
        default: 8000,
      },
      install_path: {
        type: 'string',
        description: 'Caminho para instalação',
        default: 'external/open-notebook',
      },
      
      // Output
      output_path: {
        type: 'string',
        description: 'Caminho para salvar o notebook',
      },
    },
    required: ['action'],
  },

  async execute(params) {
    const { action } = params;
    const baseUrl = process.env.OPEN_NOTEBOOK_URL || 'http://localhost:8000';
    const apiKey = process.env.OPEN_NOTEBOOK_API_KEY;

    try {
      switch (action) {
        case 'create':
          return await createNotebook(params, apiKey, baseUrl);

        case 'update':
          return await updateNotebook(params, apiKey, baseUrl);

        case 'delete':
          return await deleteNotebook(params, apiKey, baseUrl);

        case 'list':
          return await listNotebooks(apiKey, baseUrl);

        case 'execute':
          return await executeCell(params, apiKey, baseUrl);

        case 'execute_all':
          return await executeAllCells(params, apiKey, baseUrl);

        case 'run_query':
          return await runQuery(params, apiKey, baseUrl);

        case 'install':
          return await installOpenNotebook(params);

        case 'start':
          return await startOpenNotebook(params);

        case 'stop':
          return await stopOpenNotebook();

        case 'check_status':
          return await checkOpenNotebookStatus(baseUrl);

        default:
          return { error: `Ação desconhecida: ${action}` };
      }
    } catch (err) {
      return {
        error: `Não foi possível executar ação no Open Notebook: ${err.message}`,
        action,
        url: baseUrl,
        instructions: '1. Instale localmente: action: "install"
2. Inicie o servidor: action: "start"
3. Verifique status: action: "check_status"',
      };
    }
  },
};

/**
 * Cria um novo notebook
 */
async function createNotebook(params, apiKey, baseUrl) {
  const { notebook_name, content, output_path, model = 'openrouter/auto' } = params;

  if (!notebook_name) {
    return { error: 'notebook_name é obrigatório para action: "create"' };
  }

  const payload = {
    name: notebook_name,
    model,
  };

  if (content) {
    payload.cells = [{ type: 'ai', content, model }];
  }

  const headers = {
    'Content-Type': 'application/json',
    'User-Agent': 'SamuelAI/1.0',
  };

  if (apiKey) {
    headers['Authorization'] = `Bearer ${apiKey}`;
  }

  const response = await fetch(`${baseUrl}/api/v1/notebooks`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errorText = await response.text();
    return {
      error: `Erro ao criar notebook: ${response.status}`,
      details: errorText,
    };
  }

  const data = await response.json();

  // Salvar localmente se solicitado
  if (output_path) {
    saveNotebookToFile(data, output_path);
  }

  return {
    success: true,
    notebook_id: data.id,
    notebook_name: data.name,
    url: data.url,
    message: `Notebook "${notebook_name}" criado com sucesso!`,
  };
}

/**
 * Atualiza um notebook
 */
async function updateNotebook(params, apiKey, baseUrl) {
  const { notebook_id, notebook_name, content, cell_id, cell_type = 'ai', model = 'openrouter/auto' } = params;

  if (!notebook_id) {
    return { error: 'notebook_id é obrigatório para action: "update"' };
  }

  const payload = {};

  if (notebook_name) {
    payload.name = notebook_name;
  }

  if (content) {
    payload.cells = [{ type: cell_type, content, model }];
  }

  if (cell_id) {
    payload.cell_id = cell_id;
  }

  if (model) {
    payload.model = model;
  }

  const headers = {
    'Content-Type': 'application/json',
    'User-Agent': 'SamuelAI/1.0',
  };

  if (apiKey) {
    headers['Authorization'] = `Bearer ${apiKey}`;
  }

  const response = await fetch(`${baseUrl}/api/v1/notebooks/${notebook_id}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errorText = await response.text();
    return {
      error: `Erro ao atualizar notebook: ${response.status}`,
      details: errorText,
    };
  }

  const data = await response.json();

  return {
    success: true,
    notebook_id: data.id,
    notebook_name: data.name,
    updated_at: data.updated_at,
    message: 'Notebook atualizado com sucesso!',
  };
}

/**
 * Deleta um notebook
 */
async function deleteNotebook(params, apiKey, baseUrl) {
  const { notebook_id } = params;

  if (!notebook_id) {
    return { error: 'notebook_id é obrigatório para action: "delete"' };
  }

  const headers = {
    'User-Agent': 'SamuelAI/1.0',
  };

  if (apiKey) {
    headers['Authorization'] = `Bearer ${apiKey}`;
  }

  const response = await fetch(`${baseUrl}/api/v1/notebooks/${notebook_id}`, {
    method: 'DELETE',
    headers,
  });

  if (!response.ok) {
    const errorText = await response.text();
    return {
      error: `Erro ao deletar notebook: ${response.status}`,
      details: errorText,
    };
  }

  return {
    success: true,
    notebook_id,
    message: 'Notebook deletado com sucesso!',
  };
}

/**
 * Lista notebooks
 */
async function listNotebooks(apiKey, baseUrl) {
  const headers = {
    'User-Agent': 'SamuelAI/1.0',
  };

  if (apiKey) {
    headers['Authorization'] = `Bearer ${apiKey}`;
  }

  const response = await fetch(`${baseUrl}/api/v1/notebooks`, {
    method: 'GET',
    headers,
  });

  if (!response.ok) {
    const errorText = await response.text();
    return {
      error: `Erro ao listar notebooks: ${response.status}`,
      details: errorText,
    };
  }

  const data = await response.json();

  return {
    success: true,
    notebooks: data.notebooks || data || [],
    count: data.notebooks?.length || data.length || 0,
  };
}

/**
 * Executa uma célula
 */
async function executeCell(params, apiKey, baseUrl) {
  const { notebook_id, cell_id, content, model = 'openrouter/auto', temperature = 0.7, max_tokens = 1000 } = params;

  if (!notebook_id) {
    return { error: 'notebook_id é obrigatório para action: "execute"' };
  }

  if (!cell_id && !content) {
    return { error: 'Informe cell_id ou content para executar' };
  }

  const payload = {
    model,
    temperature,
    max_tokens,
  };

  if (cell_id) {
    payload.cell_id = cell_id;
  }

  if (content) {
    payload.content = content;
  }

  const headers = {
    'Content-Type': 'application/json',
    'User-Agent': 'SamuelAI/1.0',
  };

  if (apiKey) {
    headers['Authorization'] = `Bearer ${apiKey}`;
  }

  const response = await fetch(`${baseUrl}/api/v1/notebooks/${notebook_id}/execute`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errorText = await response.text();
    return {
      error: `Erro ao executar célula: ${response.status}`,
      details: errorText,
    };
  }

  const data = await response.json();

  return {
    success: true,
    notebook_id,
    cell_id: data.cell_id,
    output: data.output,
    execution_time: data.execution_time,
    model: data.model,
  };
}

/**
 * Executa todas as células
 */
async function executeAllCells(params, apiKey, baseUrl) {
  const { notebook_id, model = 'openrouter/auto' } = params;

  if (!notebook_id) {
    return { error: 'notebook_id é obrigatório para action: "execute_all"' };
  }

  const headers = {
    'Content-Type': 'application/json',
    'User-Agent': 'SamuelAI/1.0',
  };

  if (apiKey) {
    headers['Authorization'] = `Bearer ${apiKey}`;
  }

  const response = await fetch(`${baseUrl}/api/v1/notebooks/${notebook_id}/execute-all`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ model }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    return {
      error: `Erro ao executar todas as células: ${response.status}`,
      details: errorText,
    };
  }

  const data = await response.json();

  return {
    success: true,
    notebook_id,
    results: data.results || [],
    execution_time: data.total_execution_time,
    message: `Todas as células do notebook ${notebook_id} foram executadas`,
  };
}

/**
 * Executa query de IA
 */
async function runQuery(params, apiKey, baseUrl) {
  const { notebook_id, query, context = [], model = 'openrouter/auto', temperature = 0.7, max_tokens = 1000 } = params;

  if (!query) {
    return { error: 'query é obrigatório para action: "run_query"' };
  }

  const payload = {
    query,
    context,
    model,
    temperature,
    max_tokens,
  };

  if (notebook_id) {
    payload.notebook_id = notebook_id;
  }

  const headers = {
    'Content-Type': 'application/json',
    'User-Agent': 'SamuelAI/1.0',
  };

  if (apiKey) {
    headers['Authorization'] = `Bearer ${apiKey}`;
  }

  const response = await fetch(`${baseUrl}/api/v1/query`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errorText = await response.text();
    return {
      error: `Erro ao executar query: ${response.status}`,
      details: errorText,
    };
  }

  const data = await response.json();

  return {
    success: true,
    query,
    response: data.response,
    notebook_id: data.notebook_id,
    execution_time: data.execution_time,
    model: data.model,
    usage: data.usage,
  };
}

/**
 * Instala Open Notebook localmente
 */
async function installOpenNotebook(params) {
  const installPath = params.install_path || join(process.cwd(), 'external/open-notebook');

  // Verificar se já está instalado
  if (existsSync(join(installPath, 'package.json'))) {
    return {
      success: true,
      message: 'Open Notebook já está instalado!',
      path: installPath,
      next_steps: [
        '1. Inicie o servidor: action: "start"',
        '2. Acesse http://localhost:8000',
        '3. Use action: "create" para criar um notebook',
      ],
    };
  }

  // Criar diretório
  if (!existsSync(installPath)) {
    mkdirSync(installPath, { recursive: true });
  }

  // Clonar repositório
  const cloneResult = await execAsync('git clone https://github.com/lfnovo/open-notebook.git .', {
    cwd: installPath,
    encoding: 'utf8',
  });

  if (cloneResult.stderr && !cloneResult.stderr.includes('already exists')) {
    throw new Error(`Falha ao clonar repositório: ${cloneResult.stderr}`);
  }

  // Instalar dependências
  const installResult = await execAsync('npm install', {
    cwd: installPath,
    encoding: 'utf8',
  });

  if (installResult.stderr && !installResult.stderr.includes('added')) {
    console.warn('Aviso durante instalação:', installResult.stderr);
  }

  return {
    success: true,
    message: 'Open Notebook instalado com sucesso!',
    path: installPath,
    next_steps: [
      '1. Configure .env no diretório do projeto',
      '2. Inicie o servidor: action: "start" ou npm run dev',
      '3. Acesse http://localhost:8000',
    ],
  };
}

/**
 * Inicia Open Notebook
 */
async function startOpenNotebook(params) {
  const installPath = params.install_path || join(process.cwd(), 'external/open-notebook');
  const port = params.port || 8000;

  if (!existsSync(join(installPath, 'package.json'))) {
    return {
      error: 'Open Notebook não está instalado. Use action: "install" primeiro.',
      path: installPath,
    };
  }

  // Verificar se já está rodando
  try {
    const status = await checkOpenNotebookStatus(`http://localhost:${port}`);
    if (status.success && status.running) {
      return {
        success: true,
        message: 'Open Notebook já está rodando!',
        url: `http://localhost:${port}`,
        port,
      };
    }
  } catch (err) {
    // Ignorar erro, pode não estar rodando
  }

  // Iniciar em segundo plano
  const npmProcess = spawn('npm', ['run', 'dev'], {
    cwd: installPath,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      PORT: port.toString(),
    },
  });

  // Capturar saída para logging
  npmProcess.stdout.on('data', (data) => {
    console.log(`[OpenNotebook] ${data.toString()}`);
  });

  npmProcess.stderr.on('data', (data) => {
    console.error(`[OpenNotebook Error] ${data.toString()}`);
  });

  // Aguardar um pouco para verificar se subiu
  await new Promise(resolve => setTimeout(resolve, 8000));

  // Verificar se está rodando
  try {
    const status = await checkOpenNotebookStatus(`http://localhost:${port}`);
    if (status.success && status.running) {
      // Salvar PID para poder parar depois
      global.openNotebookProcess = npmProcess;

      return {
        success: true,
        message: 'Open Notebook iniciado com sucesso!',
        url: `http://localhost:${port}`,
        pid: npmProcess.pid,
        port,
      };
    }
  } catch (err) {
    npmProcess.kill();
    throw new Error(`Falha ao iniciar Open Notebook: ${err.message}`);
  }

  npmProcess.kill();
  throw new Error('Open Notebook não respondeu após iniciar. Verifique os logs.');
}

/**
 * Para Open Notebook
 */
async function stopOpenNotebook() {
  if (global.openNotebookProcess) {
    global.openNotebookProcess.kill();
    global.openNotebookProcess = null;

    return {
      success: true,
      message: 'Open Notebook parado com sucesso!',
    };
  }

  // Tentar matar processo pela porta
  try {
    const { stdout } = await execAsync(`lsof -i :8000`, { encoding: 'utf8' });
    const match = stdout.match(/(\d+)/);
    if (match) {
      const pid = match[1];
      await execAsync(`kill ${pid}`, { encoding: 'utf8' });
      return {
        success: true,
        message: `Processo ${pid} parado!`,
      };
    }
  } catch (err) {
    // Ignorar se não achar processo
  }

  return {
    success: true,
    message: 'Nenhum processo do Open Notebook encontrado para parar.',
  };
}

/**
 * Verifica status do Open Notebook
 */
async function checkOpenNotebookStatus(url) {
  try {
    const response = await fetch(`${url}/api/v1/health`, { timeout: 3000 });
    if (response.ok) {
      const data = await response.json();
      return {
        success: true,
        running: true,
        status: data.status || 'healthy',
        version: data.version,
        url,
      };
    }
  } catch (err) {
    return {
      success: false,
      running: false,
      error: err.message,
      url,
    };
  }
}

/**
 * Salva notebook em arquivo
 */
function saveNotebookToFile(notebook, outputPath) {
  try {
    const outputDir = outputPath.replace(/\\[^\\]*$/, '');
    if (!existsSync(outputDir)) {
      mkdirSync(outputDir, { recursive: true });
    }

    writeFileSync(outputPath, JSON.stringify(notebook, null, 2), 'utf8');
    return true;
  } catch (err) {
    console.warn('Não foi possível salvar notebook:', err.message);
    return false;
  }
}
