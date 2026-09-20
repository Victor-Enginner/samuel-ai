/**
 * Tool: youtube_agent_install
 * Instalação e configuração do YouTube Automation Agent
 * 
 * YouTube Automation Agent (AgentTube/Lumen) é um sistema de automação completa
 * de canal do YouTube usando agentes de IA
 * Site: https://github.com/darkzOGx/youtube-automation-agent
 * 
 * Esta tool ajuda a instalar, configurar e iniciar o YouTube Automation Agent
 */

import { exec, spawn } from 'child_process';
import { promisify } from 'util';
import { existsSync, mkdirSync, writeFileSync, readFileSync } from 'fs';
import { join } from 'path';
import fetch from 'node-fetch';

const execAsync = promisify(exec);

export default {
  name: 'youtube_agent_install',
  description: 'Instala, configura e inicia o YouTube Automation Agent (AgentTube). Esta tool guia pelo processo de setup completo, incluindo instalação de dependências, configuração de credenciais e verificação de prontidão.',
  parameters: {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        description: 'Ação a ser executada',
        enum: [
          'install',           // Instala o AgentTube
          'configure',         // Configura credenciais e settings
          'setup_youtube',     // Configura credenciais do YouTube Data API
          'setup_ai_provider',  // Configura provedor de IA
          'start',             // Inicia o AgentTube
          'stop',              // Para o AgentTube
          'check_status',      // Verifica se está rodando
          'verify_setup',      // Verifica se tudo está configurado
          'run_walkthrough',  // Executa o walkthrough interativo
          'run_readiness_check', // Executa verificação de prontidão
        ],
        required: true,
      },
      
      // Configuração do YouTube Data API
      youtube_client_id: {
        type: 'string',
        description: 'Client ID do Google Cloud (YouTube Data API)',
      },
      youtube_client_secret: {
        type: 'string',
        description: 'Client Secret do Google Cloud',
      },
      youtube_redirect_uri: {
        type: 'string',
        description: 'URI de redirect para OAuth',
        default: 'http://localhost:3456/auth/youtube/callback',
      },
      
      // Configuração do provedor de IA
      ai_provider: {
        type: 'string',
        description: 'Provedor de IA a ser usado',
        enum: ['gemini', 'openai', 'openrouter', 'kimi', 'mimo', 'glm', 'claude'],
        default: 'openrouter',
      },
      ai_api_key: {
        type: 'string',
        description: 'Chave API do provedor de IA',
      },
      
      // Configuração do canal
      channel_name: {
        type: 'string',
        description: 'Nome do canal do YouTube',
      },
      target_audience: {
        type: 'string',
        description: 'Audiência alvo',
      },
      youtube_region: {
        type: 'string',
        description: 'Região do YouTube',
        default: 'US',
      },
      default_privacy: {
        type: 'string',
        description: 'Privacidade padrão dos vídeos',
        enum: ['public', 'private', 'unlisted'],
        default: 'private',
      },
      
      // Portas
      port: {
        type: 'number',
        description: 'Porta para o AgentTube',
        default: 3456,
      },
      
      // Opções de instalação
      install_path: {
        type: 'string',
        description: 'Caminho para instalar o AgentTube',
        default: 'external/youtube-automation-agent',
      },
      auto_start: {
        type: 'boolean',
        description: 'Iniciar automaticamente após instalação',
        default: false,
      },
    },
    required: ['action'],
  },

  async execute(params) {
    const { action } = params;
    // Resolução do caminho: usa YOUTUBE_AGENT_PATH do .env se existir;
    // senão tenta o checkout irmão (youtube-automation-agent/ ao lado de samuel-ai/),
    // e por último o caminho clássico external/.
    const candidates = [
      process.env.YOUTUBE_AGENT_PATH,
      '../youtube-automation-agent',
      'external/youtube-automation-agent',
    ].filter(Boolean);
    const basePath = candidates.find(p => existsSync(join(process.cwd(), p, 'package.json')))
      || candidates[candidates.length - 1];
    const agentUrl = process.env.YOUTUBE_AGENT_URL || `http://localhost:${params.port || 3456}`;

    try {
      switch (action) {
        case 'install':
          return await installAgentTube(basePath, params);

        case 'configure':
          return await configureAgentTube(basePath, params);

        case 'setup_youtube':
          return await setupYouTubeCredentials(basePath, params);

        case 'setup_ai_provider':
          return await setupAIProvider(basePath, params);

        case 'start':
          return await startAgentTube(basePath, params.port || 3456);

        case 'stop':
          return await stopAgentTube();

        case 'check_status':
          return await checkAgentTubeStatus(agentUrl);

        case 'verify_setup':
          return await verifySetup(agentUrl);

        case 'run_walkthrough':
          return await runWalkthrough(basePath);

        case 'run_readiness_check':
          return await runReadinessCheck(agentUrl);

        default:
          return { error: `Ação desconhecida: ${action}` };
      }
    } catch (err) {
      return {
        error: `Não foi possível executar ação: ${err.message}`,
        stack: process.env.NODE_ENV === 'development' ? err.stack : undefined,
      };
    }
  },
};

/**
 * Instala o YouTube Automation Agent
 */
async function installAgentTube(basePath, params) {
  const fullPath = join(process.cwd(), basePath);

  // Verificar se já está instalado
  if (existsSync(join(fullPath, 'package.json'))) {
    return {
      success: true,
      message: 'YouTube Automation Agent já está instalado!',
      path: fullPath,
      instructions: 'Use action: "start" para iniciar o serviço',
    };
  }

  // Criar diretório
  if (!existsSync(fullPath)) {
    mkdirSync(fullPath, { recursive: true });
  }

  // Clonar repositório
  const cloneResult = await execAsync('git clone https://github.com/darkzOGx/youtube-automation-agent.git .', {
    cwd: fullPath,
    encoding: 'utf8',
  });

  if (cloneResult.stderr && !cloneResult.stderr.includes('already exists')) {
    throw new Error(`Falha ao clonar repositório: ${cloneResult.stderr}`);
  }

  // Instalar dependências
  const installResult = await execAsync('npm install', {
    cwd: fullPath,
    encoding: 'utf8',
  });

  if (installResult.stderr && !installResult.stderr.includes('added')) {
    console.warn('Aviso durante instalação:', installResult.stderr);
  }

  // Configurar .env básico
  const envContent = generateBasicEnv(params);
  writeFileSync(join(fullPath, '.env'), envContent, 'utf8');

  return {
    success: true,
    message: 'YouTube Automation Agent instalado com sucesso!',
    path: fullPath,
    next_steps: [
      '1. Configure as credenciais do YouTube Data API: action: "setup_youtube"',
      '2. Configure o provedor de IA: action: "setup_ai_provider"',
      '3. Inicie o serviço: action: "start"',
      '4. Execute o walkthrough: action: "run_walkthrough"',
    ],
  };
}

/**
 * Configura o AgentTube
 */
async function configureAgentTube(basePath, params) {
  const fullPath = join(process.cwd(), basePath);

  if (!existsSync(join(fullPath, 'package.json'))) {
    return {
      error: 'YouTube Automation Agent não está instalado. Use action: "install" primeiro.',
    };
  }

  // Gerar configuração completa
  const envContent = generateFullEnv(params);
  writeFileSync(join(fullPath, '.env'), envContent, 'utf8');

  return {
    success: true,
    message: 'YouTube Automation Agent configurado com sucesso!',
    path: fullPath,
    configuration: Object.fromEntries(
      envContent.split('\n')
        .filter(line => line && !line.startsWith('#'))
        .map(line => {
          const [key, value] = line.split('=');
          return [key, value];
        })
    ),
  };
}

/**
 * Configura credenciais do YouTube Data API
 */
async function setupYouTubeCredentials(basePath, params) {
  const fullPath = join(process.cwd(), basePath);
  const configDir = join(fullPath, 'config');

  // Criar diretório de config se não existir
  if (!existsSync(configDir)) {
    mkdirSync(configDir, { recursive: true });
  }

  // Verificar se já existe credentials.json
  const credsPath = join(configDir, 'credentials.json');
  if (existsSync(credsPath)) {
    return {
      success: true,
      message: 'Credenciais do YouTube Data API já configuradas!',
      path: credsPath,
      warning: 'Se precisar trocar, remova o arquivo e execute novamente.',
    };
  }

  // Criar credentials.json
  if (!params.youtube_client_id || !params.youtube_client_secret) {
    return {
      error: 'Informe youtube_client_id e youtube_client_secret para configurar as credenciais.',
      instructions: `1. Acesse: https://console.cloud.google.com/
2. Crie um projeto
3. Ative a API "YouTube Data API v3"
4. Crie credenciais OAuth 2.0 (Desktop app)
5. Copie o Client ID e Client Secret
6. Execute novamente com esses valores`,
    };
  }

  const credentials = {
    installed: {
      client_id: params.youtube_client_id,
      client_secret: params.youtube_client_secret,
      redirect_uris: [params.youtube_redirect_uri || 'http://localhost:3456/auth/youtube/callback'],
    },
  };

  writeFileSync(credsPath, JSON.stringify(credentials, null, 2), 'utf8');

  return {
    success: true,
    message: 'Credenciais do YouTube Data API configuradas com sucesso!',
    path: credsPath,
    next_steps: [
      '1. Configure o provedor de IA: action: "setup_ai_provider"',
      '2. Inicie o AgentTube: action: "start"',
      '3. Execute o walkthrough: action: "run_walkthrough"',
    ],
  };
}

/**
 * Configura provedor de IA
 */
async function setupAIProvider(basePath, params) {
  const fullPath = join(process.cwd(), basePath);
  const envPath = join(fullPath, '.env');

  if (!existsSync(envPath)) {
    // Criar .env se não existir
    writeFileSync(envPath, '', 'utf8');
  }

  let envContent = readFileSync(envPath, 'utf8');

  // Remover configurações antigas de IA
  const lines = envContent.split('\n')
    .filter(line => !line.startsWith('OPENAI_API_KEY=') 
      && !line.startsWith('OPENROUTER_API_KEY=')
      && !line.startsWith('GEMINI_API_KEY=')
      && !line.startsWith('MOONSHOT_API_KEY=')
      && !line.startsWith('MIMO_API_KEY=')
      && !line.startsWith('GLM_API_KEY=')
      && !line.startsWith('AI_PROVIDER='));

  // Adicionar nova configuração
  const aiProvider = params.ai_provider || 'openrouter';
  const aiApiKey = params.ai_api_key;

  if (!aiApiKey) {
    return {
      error: 'Informe ai_api_key para configurar o provedor de IA.',
      instructions: `1. Obtenha sua chave API do provedor ${aiProvider}
2. Execute novamente com ai_api_key=sua_chave`,
    };
  }

  lines.push('');
  lines.push('# AI Provider Configuration');
  
  switch (aiProvider) {
    case 'openai':
      lines.push(`OPENAI_API_KEY=${aiApiKey}`);
      break;
    case 'openrouter':
      lines.push(`OPENROUTER_API_KEY=${aiApiKey}`);
      break;
    case 'gemini':
      lines.push(`GEMINI_API_KEY=${aiApiKey}`);
      break;
    case 'kimi':
      lines.push(`MOONSHOT_API_KEY=${aiApiKey}`);
      break;
    case 'mimo':
      lines.push(`MIMO_API_KEY=${aiApiKey}`);
      break;
    case 'glm':
      lines.push(`GLM_API_KEY=${aiApiKey}`);
      break;
    case 'claude':
      lines.push(`ANTHROPIC_API_KEY=${aiApiKey}`);
      break;
  }

  envContent = lines.join('\n');
  writeFileSync(envPath, envContent, 'utf8');

  return {
    success: true,
    message: `Provedor de IA ${aiProvider} configurado com sucesso!`,
    provider: aiProvider,
    next_steps: [
      '1. Inicie o AgentTube: action: "start"',
      '2. Execute o walkthrough: action: "run_walkthrough"',
    ],
  };
}

/**
 * Inicia o AgentTube
 */
async function startAgentTube(basePath, port) {
  const fullPath = join(process.cwd(), basePath);

  if (!existsSync(join(fullPath, 'package.json'))) {
    return {
      error: 'YouTube Automation Agent não está instalado. Use action: "install" primeiro.',
    };
  }

  // Verificar se já está rodando
  try {
    const status = await checkAgentTubeStatus(`http://localhost:${port}`);
    if (status.success) {
      return {
        success: true,
        message: 'YouTube Automation Agent já está rodando!',
        url: `http://localhost:${port}`,
      };
    }
  } catch (err) {
    // Ignorar erro, pode não estar rodando
  }

  // Iniciar em segundo plano
  const npmProcess = spawn('npm', ['start'], {
    cwd: fullPath,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      PORT: port.toString(),
    },
  });

  // Capturar saída para logging
  npmProcess.stdout.on('data', (data) => {
    console.log(`[AgentTube] ${data.toString()}`);
  });

  npmProcess.stderr.on('data', (data) => {
    console.error(`[AgentTube Error] ${data.toString()}`);
  });

  // Aguardar um pouco para verificar se subiu
  await new Promise(resolve => setTimeout(resolve, 5000));

  // Verificar se está rodando
  try {
    const status = await checkAgentTubeStatus(`http://localhost:${port}`);
    if (status.success) {
      // Salvar PID para poder parar depois
      global.youtubeAgentProcess = npmProcess;
      
      return {
        success: true,
        message: 'YouTube Automation Agent iniciado com sucesso!',
        url: `http://localhost:${port}`,
        pid: npmProcess.pid,
        instructions: `1. Acesse o dashboard em http://localhost:${port}
2. Execute o walkthrough para configurar o resto
3. Use as tools youtube_agent_manage para gerenciar seu canal`,
      };
    }
  } catch (err) {
    npmProcess.kill();
    throw new Error(`Falha ao iniciar AgentTube: ${err.message}`);
  }

  npmProcess.kill();
  throw new Error('AgentTube não respondeu após iniciar. Verifique os logs.');
}

/**
 * Para o AgentTube
 */
async function stopAgentTube() {
  if (global.youtubeAgentProcess) {
    global.youtubeAgentProcess.kill();
    global.youtubeAgentProcess = null;
    
    return {
      success: true,
      message: 'YouTube Automation Agent parado com sucesso!',
    };
  }

  // Tentar matar processo pela porta (Windows: netstat+taskkill · Unix: lsof+kill)
  try {
    const isWindows = process.platform === 'win32';
    const { stdout } = isWindows
      ? await execAsync('netstat -ano | findstr :3456 | findstr LISTENING', { encoding: 'utf8' })
      : await execAsync('lsof -i :3456', { encoding: 'utf8' });
    const pid = isWindows
      ? stdout.trim().split('\n')[0]?.trim().split(/\s+/).pop()
      : stdout.match(/(\d+)/)?.[1];
    if (pid && /^\d+$/.test(pid)) {
      await execAsync(isWindows ? `taskkill /PID ${pid} /F` : `kill ${pid}`, { encoding: 'utf8' });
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
    message: 'Nenhum processo do YouTube Automation Agent encontrado para parar.',
  };
}

/**
 * Verifica status do AgentTube
 */
async function checkAgentTubeStatus(url) {
  try {
    const response = await fetch(`${url}/health`, { timeout: 3000 });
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
    };
  }
}

/**
 * Verifica se tudo está configurado
 */
async function verifySetup(url) {
  try {
    const response = await fetch(`${url}/api/readiness`, { timeout: 5000 });
    if (response.ok) {
      const data = await response.json();
      return {
        success: true,
        ready: data.ready || false,
        checks: data.checks || [],
        blocking_issues: data.blockingIssues || [],
        message: data.ready ? 'Tudo está pronto para produção!' : 'Há problemas a resolver.',
      };
    }
    return {
      success: false,
      error: 'Não foi possível verificar prontidão.',
    };
  } catch (err) {
    return {
      success: false,
      error: err.message,
      running: false,
    };
  }
}

/**
 * Executa o walkthrough interativo
 */
async function runWalkthrough(basePath) {
  const fullPath = join(process.cwd(), basePath);

  if (!existsSync(join(fullPath, 'package.json'))) {
    return {
      error: 'YouTube Automation Agent não está instalado. Use action: "install" primeiro.',
    };
  }

  // Executar walkthrough
  const walkthroughProcess = spawn('npm', ['run', 'walkthrough'], {
    cwd: fullPath,
    stdio: 'inherit',
  });

  walkthroughProcess.on('close', (code) => {
    if (code === 0) {
      console.log('Walkthrough concluído com sucesso!');
    } else {
      console.error('Walkthrough falhou com código:', code);
    }
  });

  return {
    success: true,
    message: 'Walkthrough do YouTube Automation Agent iniciado!',
    instructions: 'Siga as instruções no terminal para concluir a configuração.',
  };
}

/**
 * Executa verificação de prontidão
 */
async function runReadinessCheck(url) {
  try {
    const response = await fetch(`${url}/api/readiness/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ includePaidMedia: false }),
      timeout: 30000,
    });

    if (response.ok) {
      const data = await response.json();
      return {
        success: true,
        message: 'Verificação de prontidão executada!',
        results: data,
      };
    }

    const errorText = await response.text();
    return {
      success: false,
      error: `API retornou ${response.status}: ${errorText}`,
    };
  } catch (err) {
    return {
      success: false,
      error: err.message,
    };
  }
}

/**
 * Gera configuração .env básica
 */
function generateBasicEnv(params) {
  return `# YouTube Automation Agent Configuration
# Gerado por Samuel AI

# Application
NODE_ENV=production
PORT=${params.port || 3456}
CHANNEL_NAME=${params.channel_name || 'My YouTube Channel'}
TARGET_AUDIENCE=${params.target_audience || ''}
YOUTUBE_REGION=${params.youtube_region || 'US'}
DEFAULT_PRIVACY_STATUS=${params.default_privacy || 'private'}

# YouTube Data API (configure com action: "setup_youtube")
# GOOGLE_CLIENT_ID=
# GOOGLE_CLIENT_SECRET=

# AI Provider (configure com action: "setup_ai_provider")
# OPENAI_API_KEY=
# OPENROUTER_API_KEY=
# GEMINI_API_KEY=

# Optional settings
MAX_CONCURRENT_JOBS=1
GENERATION_STAGE_MAX_ATTEMPTS=2
GENERATION_RETRY_BASE_MS=1000
`;
}

/**
 * Gera configuração .env completa
 */
function generateFullEnv(params) {
  return `# YouTube Automation Agent Configuration
# Gerado por Samuel AI

# Application
NODE_ENV=production
PORT=${params.port || 3456}
CHANNEL_NAME=${params.channel_name || 'My YouTube Channel'}
TARGET_AUDIENCE=${params.target_audience || ''}
YOUTUBE_REGION=${params.youtube_region || 'US'}
DEFAULT_PRIVACY_STATUS=${params.default_privacy || 'private'}

# AI Provider (selecione um)
${params.ai_provider === 'openai' ? `OPENAI_API_KEY=${params.ai_api_key || ''}` : ''}
${params.ai_provider === 'openrouter' ? `OPENROUTER_API_KEY=${params.ai_api_key || ''}` : ''}
${params.ai_provider === 'gemini' ? `GEMINI_API_KEY=${params.ai_api_key || ''}` : ''}
${params.ai_provider === 'kimi' ? `MOONSHOT_API_KEY=${params.ai_api_key || ''}` : ''}
${params.ai_provider === 'mimo' ? `MIMO_API_KEY=${params.ai_api_key || ''}` : ''}
${params.ai_provider === 'glm' ? `GLM_API_KEY=${params.ai_api_key || ''}` : ''}

# YouTube Data API
# Coloque as credenciais em config/credentials.json
# Ou configure com action: "setup_youtube"

# Optional: TTS providers
# ELEVENLABS_API_KEY=
# ELEVENLABS_VOICE_ID=

# Optional: AI Video providers
# VIDEO_PROVIDER=slideshow
# VIDEO_GENERATION_MODE=hybrid
# VIDEO_MAX_GENERATED_SECONDS=60

# Optional: premium video providers
# REPLICATE_API_TOKEN=
# MINIMAX_API_KEY=
# KLING_ACCESS_KEY=
# KLING_SECRET_KEY=
# DASHSCOPE_API_KEY=

# Performance tuning
MAX_CONCURRENT_JOBS=1
GENERATION_STAGE_MAX_ATTEMPTS=2
GENERATION_RETRY_BASE_MS=1000
`;
}
