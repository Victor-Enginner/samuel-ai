/**
 * Tool: codenotch
 * Monitoramento de limites de uso de IA
 * 
 * CodeNotch é um app macOS que monitora os limites de uso de servicios de IA
 * como Claude Code, Cursor, Codex e Antigravity
 * Site: https://github.com/vinzdg/codenotch
 * 
 * IMPORTANTE: CodeNotch é um aplicativo nativo para macOS e NÃO funciona no Windows.
 * 
 * Alternativas para Windows:
 * - Use o script codenotch_windows.js (implementação alternativa em Node.js)
 * - Configure alertas manualmente via API dos provedores
 * - Use ferramentas como Windows Task Scheduler com scripts de verificação
 */

import { exec, spawn } from 'child_process';
import { promisify } from 'util';
import { existsSync, mkdirSync, writeFileSync, readFileSync } from 'fs';
import { join } from 'path';
import fetch from 'node-fetch';

const execAsync = promisify(exec);

export default {
  name: 'codenotch',
  description: 'Monitora limites de uso de serviços de IA (Claude Code, Cursor, etc.). Como o CodeNotch é macOS-only, esta tool fornece uma alternativa para Windows ou orientações para macOS.',
  parameters: {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        description: 'Ação a ser executada',
        enum: [
          'check_limits',      // Verificar limites de todos os serviços
          'check_claude',      // Verificar limite do Claude Code
          'check_cursor',      // Verificar limite do Cursor
          'check_codex',       // Verificar limite do GitHub Codex
          'check_antigravity', // Verificar limite do Antigravity
          'setup_windows',     // Configurar monitoramento no Windows
          'install_macos',     // Instalar CodeNotch no macOS
          'start_monitor',     // Iniciar monitoramento (Windows alternative)
          'stop_monitor',      // Parar monitoramento
          'get_usage',         // Obter uso atual de um serviço
        ],
        required: true,
      },
      
      // Parâmetros específicos
      service: {
        type: 'string',
        description: 'Serviço específico a ser verificado',
        enum: ['claude', 'cursor', 'codex', 'antigravity', 'groq', 'openrouter', 'openai'],
      },
      
      // Configuração de API
      claude_api_key: {
        type: 'string',
        description: 'Chave API do Claude (para verificação direta)',
      },
      cursor_api_key: {
        type: 'string',
        description: 'Chave API do Cursor',
      },
      github_token: {
        type: 'string',
        description: 'Token do GitHub (para Codex)',
      },
      
      // Configuração de alertas
      alert_threshold: {
        type: 'number',
        description: 'Percentual de uso para alerta (0-100)',
        default: 80,
      },
      
      // Saída
      output_path: {
        type: 'string',
        description: 'Caminho para salvar relatório',
      },
    },
    required: ['action'],
  },

  async execute(params) {
    const { action } = params;

    // Verificar se está no Windows
    const isWindows = process.platform === 'win32';
    const isMac = process.platform === 'darwin';

    // Para actions macOS-only, avisar se não for macOS
    const macOnlyActions = ['install_macos'];
    if (macOnlyActions.includes(action) && !isMac) {
      return {
        error: `Ação "${action}" requer macOS. Você está no ${process.platform}.`,
        alternative: 'Use actions: "setup_windows", "start_monitor", "check_limits" para alternativas no Windows.',
      };
    }

    try {
      switch (action) {
        case 'check_limits':
          return await checkAllLimits(params);

        case 'check_claude':
          return await checkClaudeLimit(params);

        case 'check_cursor':
          return await checkCursorLimit(params);

        case 'check_codex':
          return await checkCodexLimit(params);

        case 'check_antigravity':
          return await checkAntigravityLimit(params);

        case 'setup_windows':
          return await setupWindowsMonitoring(params);

        case 'install_macos':
          return await installCodeNotchMac();

        case 'start_monitor':
          return await startWindowsMonitor(params);

        case 'stop_monitor':
          return await stopWindowsMonitor();

        case 'get_usage':
          return await getUsage(params);

        default:
          return { error: `Ação desconhecida: ${action}` };
      }
    } catch (err) {
      return {
        error: `Não foi possível executar ação: ${err.message}`,
        action,
        platform: process.platform,
        instructions: getPlatformInstructions(process.platform),
      };
    }
  },
};

/**
 * Verifica limites de todos os serviços
 */
async function checkAllLimits(params) {
  const results = {};

  // Verificar Claude Code
  const claude = await checkClaudeLimit(params);
  if (claude.success) {
    results.claude = claude;
  }

  // Verificar Cursor
  const cursor = await checkCursorLimit(params);
  if (cursor.success) {
    results.cursor = cursor;
  }

  // Verificar GitHub Codex
  const codex = await checkCodexLimit(params);
  if (codex.success) {
    results.codex = codex;
  }

  // Verificar Groq
  const groq = await checkGroqLimit(params);
  if (groq.success) {
    results.groq = groq;
  }

  // Verificar OpenRouter
  const openrouter = await checkOpenRouterLimit(params);
  if (openrouter.success) {
    results.openrouter = openrouter;
  }

  return {
    success: true,
    results,
    summary: generateSummary(results),
    message: `Verifiquei limites de ${Object.keys(results).length} serviços`,
  };
}

/**
 * Verifica limite do Claude Code
 */
async function checkClaudeLimit(params) {
  const apiKey = params.claude_api_key || process.env.CLAUDE_API_KEY || process.env.ANTHROPIC_API_KEY;

  if (!apiKey) {
    return {
      success: false,
      service: 'claude',
      error: 'CLAUDE_API_KEY não configurado',
      instructions: 'Adicione CLAUDE_API_KEY ao .env para verificar limite',
    };
  }

  try {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'GET',
      headers: {
        'x-api-key': apiKey,
        'Content-Type': 'application/json',
        'anthropic-version': '2023-06-01',
      },
    });

    const data = await response.json();

    // Extrair informações de limite do header
    const rateLimitInfo = {
      remaining: response.headers.get('rate-limit-remaining') || 'unknown',
      reset: response.headers.get('rate-limit-reset') || 'unknown',
      limit: response.headers.get('rate-limit-limit') || 'unknown',
    };

    return {
      success: true,
      service: 'claude',
      limit: rateLimitInfo.limit,
      remaining: rateLimitInfo.remaining,
      reset_at: new Date(parseInt(rateLimitInfo.reset) * 1000).toISOString(),
      usage_percent: rateLimitInfo.limit !== 'unknown' 
        ? Math.round((1 - (parseInt(rateLimitInfo.remaining) / parseInt(rateLimitInfo.limit))) * 100)
        : null,
      status: rateLimitInfo.remaining === '0' ? 'LIMIT_REACHED' : 'OK',
    };
  } catch (err) {
    return {
      success: false,
      service: 'claude',
      error: err.message,
      instructions: 'Verifique se sua CLAUDE_API_KEY está correta',
    };
  }
}

/**
 * Verifica limite do Cursor
 */
async function checkCursorLimit(params) {
  const apiKey = params.cursor_api_key || process.env.CURSOR_API_KEY;

  if (!apiKey) {
    return {
      success: false,
      service: 'cursor',
      error: 'CURSOR_API_KEY não configurado',
      instructions: 'Adicione CURSOR_API_KEY ao .env',
    };
  }

  try {
    // Cursor usa a API do Anthropic
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'GET',
      headers: {
        'x-api-key': apiKey,
        'Content-Type': 'application/json',
        'anthropic-version': '2023-06-01',
      },
    });

    const rateLimitInfo = {
      remaining: response.headers.get('rate-limit-remaining') || 'unknown',
      reset: response.headers.get('rate-limit-reset') || 'unknown',
      limit: response.headers.get('rate-limit-limit') || 'unknown',
    };

    return {
      success: true,
      service: 'cursor',
      limit: rateLimitInfo.limit,
      remaining: rateLimitInfo.remaining,
      reset_at: new Date(parseInt(rateLimitInfo.reset) * 1000).toISOString(),
      usage_percent: rateLimitInfo.limit !== 'unknown' 
        ? Math.round((1 - (parseInt(rateLimitInfo.remaining) / parseInt(rateLimitInfo.limit))) * 100)
        : null,
      status: rateLimitInfo.remaining === '0' ? 'LIMIT_REACHED' : 'OK',
    };
  } catch (err) {
    return {
      success: false,
      service: 'cursor',
      error: err.message,
    };
  }
}

/**
 * Verifica limite do GitHub Codex
 */
async function checkCodexLimit(params) {
  const token = params.github_token || process.env.GITHUB_TOKEN || process.env.GITHUB_API_TOKEN;

  if (!token) {
    return {
      success: false,
      service: 'codex',
      error: 'GITHUB_TOKEN não configurado',
      instructions: 'Adicione GITHUB_TOKEN ao .env para verificar limite do Codex',
    };
  }

  try {
    // GitHub Codex usa a API do GitHub
    const response = await fetch('https://api.github.com/rate_limit', {
      method: 'GET',
      headers: {
        'Authorization': `token ${token}`,
        'User-Agent': 'SamuelAI/1.0',
      },
    });

    const data = await response.json();

    return {
      success: true,
      service: 'codex',
      limit: data.rate?.limit || data.resources?.core?.limit,
      remaining: data.rate?.remaining || data.resources?.core?.remaining,
      reset_at: new Date(data.rate?.reset * 1000 || data.resources?.core?.reset * 1000).toISOString(),
      usage_percent: data.rate?.limit 
        ? Math.round((1 - (data.rate.remaining / data.rate.limit)) * 100)
        : null,
      status: (data.rate?.remaining || 0) === 0 ? 'LIMIT_REACHED' : 'OK',
      codex_specific: {
        // Codex tem limites separados que não são expostos publicamente
        note: 'Codex limits are not exposed via API. This shows GitHub API limits.',
        estimated_codex_limit: 1000, // Estimativa baseada em documentação
      },
    };
  } catch (err) {
    return {
      success: false,
      service: 'codex',
      error: err.message,
    };
  }
}

/**
 * Verifica limite do Antigravity
 */
async function checkAntigravityLimit(params) {
  // Antigravity não tem API pública para verificar limites
  return {
    success: true,
    service: 'antigravity',
    limit: 'unlimited',
    remaining: 'unknown',
    note: 'Antigravity não expõe limites via API. Verifique no app.',
    status: 'UNKNOWN',
  };
}

/**
 * Verifica limite do Groq
 */
async function checkGroqLimit(params) {
  const apiKey = process.env.GROQ_API_KEY;

  if (!apiKey) {
    return {
      success: false,
      service: 'groq',
      error: 'GROQ_API_KEY não configurado',
    };
  }

  try {
    const response = await fetch('https://api.groq.com/openai/v1/models', {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
    });

    const rateLimitInfo = {
      remaining: response.headers.get('x-ratelimit-remaining-tokens') || 
                 response.headers.get('x-ratelimit-remaining-requests'),
      reset: response.headers.get('x-ratelimit-reset-requests') || 
             response.headers.get('x-ratelimit-reset-tokens'),
      limit: response.headers.get('x-ratelimit-limit-requests') || 
             response.headers.get('x-ratelimit-limit-tokens'),
    };

    return {
      success: true,
      service: 'groq',
      limit: rateLimitInfo.limit || '30 RPM / 100K tokens/day',
      remaining: rateLimitInfo.remaining,
      reset_at: rateLimitInfo.reset ? new Date(parseInt(rateLimitInfo.reset) * 1000).toISOString() : null,
      usage_percent: rateLimitInfo.limit && rateLimitInfo.limit !== 'unknown' 
        ? Math.round((1 - (parseInt(rateLimitInfo.remaining) / parseInt(rateLimitInfo.limit))) * 100)
        : null,
      status: rateLimitInfo.remaining === '0' ? 'LIMIT_REACHED' : 'OK',
    };
  } catch (err) {
    return {
      success: false,
      service: 'groq',
      error: err.message,
    };
  }
}

/**
 * Verifica limite do OpenRouter
 */
async function checkOpenRouterLimit(params) {
  const apiKey = process.env.OPENROUTER_API_KEY;

  if (!apiKey) {
    return {
      success: false,
      service: 'openrouter',
      error: 'OPENROUTER_API_KEY não configurado',
    };
  }

  try {
    const response = await fetch('https://openrouter.ai/api/v1/models', {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
    });

    const rateLimitInfo = {
      remaining: response.headers.get('x-ratelimit-remaining') || 
                 response.headers.get('x-ratelimit-remaining-requests'),
      reset: response.headers.get('x-ratelimit-reset') || 
             response.headers.get('x-ratelimit-reset-requests'),
      limit: response.headers.get('x-ratelimit-limit') || 
             response.headers.get('x-ratelimit-limit-requests'),
    };

    return {
      success: true,
      service: 'openrouter',
      limit: rateLimitInfo.limit || '20 RPM',
      remaining: rateLimitInfo.remaining,
      reset_at: rateLimitInfo.reset ? new Date(parseInt(rateLimitInfo.reset) * 1000).toISOString() : null,
      usage_percent: rateLimitInfo.limit && rateLimitInfo.limit !== 'unknown' 
        ? Math.round((1 - (parseInt(rateLimitInfo.remaining) / parseInt(rateLimitInfo.limit))) * 100)
        : null,
      status: rateLimitInfo.remaining === '0' ? 'LIMIT_REACHED' : 'OK',
    };
  } catch (err) {
    return {
      success: false,
      service: 'openrouter',
      error: err.message,
    };
  }
}

/**
 * Obtém uso de um serviço específico
 */
async function getUsage(params) {
  const { service } = params;

  if (!service) {
    return { error: 'service é obrigatório para action: "get_usage"' };
  }

  switch (service) {
    case 'claude':
      return await checkClaudeLimit(params);
    case 'cursor':
      return await checkCursorLimit(params);
    case 'codex':
      return await checkCodexLimit(params);
    case 'antigravity':
      return await checkAntigravityLimit(params);
    case 'groq':
      return await checkGroqLimit(params);
    case 'openrouter':
      return await checkOpenRouterLimit(params);
    default:
      return { error: `Serviço desconhecido: ${service}` };
  }
}

/**
 * Configura monitoramento no Windows
 */
async function setupWindowsMonitoring(params) {
  const monitorPath = join(process.cwd(), 'scripts', 'codenotch_monitor');

  // Criar diretório
  if (!existsSync(monitorPath)) {
    mkdirSync(monitorPath, { recursive: true });
  }

  // Criar script de monitoramento
  const monitorScript = `// CodeNotch Windows Alternative
// Monitora limites de uso de IA no Windows
// Execute: node scripts/codenotch_monitor/monitor.js

import fetch from 'node-fetch';
import { setTimeout } from 'timers/promises';

const SERVICES = {
  claude: {
    check: async (apiKey) => {
      if (!apiKey) return null;
      try {
        const res = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'GET',
          headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
        });
        return {
          service: 'claude',
          remaining: res.headers.get('rate-limit-remaining'),
          limit: res.headers.get('rate-limit-limit'),
          reset: res.headers.get('rate-limit-reset'),
        };
      } catch (e) { return null; }
    },
  },
  groq: {
    check: async (apiKey) => {
      if (!apiKey) return null;
      try {
        const res = await fetch('https://api.groq.com/openai/v1/models', {
          method: 'GET',
          headers: { 'Authorization': \`Bearer \${apiKey}\` },
        });
        return {
          service: 'groq',
          remaining: res.headers.get('x-ratelimit-remaining-requests'),
          limit: res.headers.get('x-ratelimit-limit-requests'),
          reset: res.headers.get('x-ratelimit-reset-requests'),
        };
      } catch (e) { return null; }
    },
  },
  openrouter: {
    check: async (apiKey) => {
      if (!apiKey) return null;
      try {
        const res = await fetch('https://openrouter.ai/api/v1/models', {
          method: 'GET',
          headers: { 'Authorization': \`Bearer \${apiKey}\` },
        });
        return {
          service: 'openrouter',
          remaining: res.headers.get('x-ratelimit-remaining'),
          limit: res.headers.get('x-ratelimit-limit'),
          reset: res.headers.get('x-ratelimit-reset'),
        };
      } catch (e) { return null; }
    },
  },
};

async function checkAll() {
  console.log('\\n' + '='.repeat(50));
  console.log('CodeNotch Windows - Verificando limites de IA');
  console.log('='.repeat(50) + '\\n');

  const apiKeys = {
    claude: process.env.CLAUDE_API_KEY || process.env.ANTHROPIC_API_KEY,
    groq: process.env.GROQ_API_KEY,
    openrouter: process.env.OPENROUTER_API_KEY,
  };

  for (const [service, config] of Object.entries(SERVICES)) {
    const result = await config.check(apiKeys[service]);
    if (result) {
      const usage = result.limit && result.remaining 
        ? Math.round((1 - (parseInt(result.remaining) / parseInt(result.limit))) * 100) + '%'
        : 'unknown';
      console.log(\`🔍 \${service.toUpperCase()}: \${result.remaining}/\${result.limit} (\${usage})\`);
    } else {
      console.log(\`⚠️  \${service.toUpperCase()}: Chave API não configurada\`);
    }
  }
  
  console.log('\\n' + '='.repeat(50) + '\\n');
}

// Verificar a cada hora
async function monitor() {
  while (true) {
    await checkAll();
    await setTimeout(3600000); // 1 hora
  }
}

// Verificar uma vez e saír (para uso manual)
async function checkOnce() {
  await checkAll();
  process.exit(0);
}

// Iniciar
const mode = process.argv[2];
if (mode === 'daemon') {
  console.log('🚀 Monitoramento contínuo iniciado (Ctrl+C para parar)');
  monitor().catch(console.error);
} else {
  checkOnce().catch(console.error);
}
`;

  writeFileSync(join(monitorPath, 'monitor.js'), monitorScript, 'utf8');

  // Criar script package.json
  const packageJson = {
    name: 'codenotch-windows-monitor',
    version: '1.0.0',
    type: 'module',
    dependencies: {
      'node-fetch': '^3.3.2',
    },
  };

  writeFileSync(join(monitorPath, 'package.json'), JSON.stringify(packageJson, null, 2), 'utf8');

  return {
    success: true,
    message: 'CodeNotch Windows alternative configurado!',
    monitor_path: monitorPath,
    instructions: [
      '1. Instale dependências: cd scripts/codenotch_monitor && npm install',
      '2. Configure suas chaves API no .env',
      '3. Execute uma vez: node scripts/codenotch_monitor/monitor.js',
      '4. Para monitoramento contínuo: node scripts/codenotch_monitor/monitor.js daemon',
      '5. Ou use esta tool com action: "start_monitor"',
    ],
  };
}

/**
 * Instala CodeNotch no macOS
 */
async function installCodeNotchMac() {
  return {
    success: true,
    message: 'Instruções para instalar CodeNotch no macOS:',
    steps: [
      '1. Baixe o app em: https://github.com/vinzdg/codenotch/releases',
      '2. Abra o arquivo .dmg e arraste o CodeNotch para a pasta Applications',
      '3. Abra o CodeNotch na pasta Applications',
      '4. Configure suas chaves API nas preferências do app',
      '5. O CodeNotch ficará na barra de menu superior',
    ],
    note: 'CodeNotch é exclusivo para macOS e não funciona no Windows. Use as alternativas para Windows com action: "setup_windows".',
    mac_only: true,
  };
}

/**
 * Inicia monitoramento no Windows
 */
async function startWindowsMonitor(params) {
  const monitorPath = join(process.cwd(), 'scripts', 'codenotch_monitor', 'monitor.js');

  if (!existsSync(monitorPath)) {
    return {
      error: 'Monitor não configurado. Execute action: "setup_windows" primeiro.',
    };
  }

  // Verificar se já está rodando
  if (global.codenotchMonitorProcess) {
    return {
      success: true,
      message: 'Monitoramento do CodeNotch já está rodando!',
    };
  }

  // Iniciar monitoramento em segundo plano
  const nodeProcess = spawn('node', [monitorPath, 'daemon'], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
    },
  });

  // Capturar saída
  nodeProcess.stdout.on('data', (data) => {
    console.log(`[CodeNotch Monitor] ${data.toString()}`);
  });

  nodeProcess.stderr.on('data', (data) => {
    console.error(`[CodeNotch Monitor Error] ${data.toString()}`);
  });

  global.codenotchMonitorProcess = nodeProcess;

  return {
    success: true,
    message: 'Monitoramento do CodeNotch iniciado!',
    pid: nodeProcess.pid,
    instructions: 'O monitor irá verificar limites a cada hora. Para parar, use action: "stop_monitor".',
  };
}

/**
 * Para monitoramento no Windows
 */
async function stopWindowsMonitor() {
  if (global.codenotchMonitorProcess) {
    global.codenotchMonitorProcess.kill();
    global.codenotchMonitorProcess = null;
    return {
      success: true,
      message: 'Monitoramento do CodeNotch parado!',
    };
  }

  return {
    success: true,
    message: 'Nenhum monitoramento do CodeNotch em execução.',
  };
}

/**
 * Gera resumo dos limites
 */
function generateSummary(results) {
  const alerts = [];
  const ok = [];

  for (const [service, data] of Object.entries(results)) {
    if (data.usage_percent && data.usage_percent >= 80) {
      alerts.push({
        service,
        usage: data.usage_percent + '%',
        message: `⚠️ ${service.toUpperCase()} está em ${data.usage_percent}% de uso!`,
      });
    } else {
      ok.push({
        service,
        usage: data.usage_percent ? data.usage_percent + '%' : 'unknown',
      });
    }
  }

  return {
    alerts,
    ok,
    total_services: Object.keys(results).length,
    critical: alerts.length,
  };
}

/**
 * Retorna instruções com base na plataforma
 */
function getPlatformInstructions(platform) {
  const instructions = {
    win32: [
      'Para Windows, o CodeNotch original não funciona.',
      'Use as alternativas:',
      '1. action: "setup_windows" - Configura monitoramento no Windows',
      '2. action: "start_monitor" - Inicia monitoramento contínuo',
      '3. action: "check_limits" - Verifica limites manualmente',
      '4. Configure alertas via Windows Task Scheduler',
    ],
    darwin: [
      'Para macOS, instale o CodeNotch nativo:',
      '1. Baixe em: https://github.com/vinzdg/codenotch/releases',
      '2. Ou use action: "install_macos"',
      '3. Configure suas chaves API nas preferências do app',
    ],
    linux: [
      'CodeNotch não tem versão Linux oficial.',
      'Use as mesmas alternativas do Windows:',
      '1. action: "setup_windows" - Configura monitoramento',
      '2. action: "check_limits" - Verifica limites manualmente',
    ],
  };

  return instructions[platform] || instructions.win32;
}
