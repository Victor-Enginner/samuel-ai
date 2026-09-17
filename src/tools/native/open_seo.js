/**
 * Tool: open_seo
 * Análise SEO com Open SEO
 * 
 * Open SEO é uma alternativa open-source ao Semrush e Ahrefs
 * para análise de SEO e研发
 * Site: https://openseo.so
 * GitHub: https://github.com/every-app/open-seo
 * 
 * Requisitos:
 * - Open SEO deve estar rodando (local ou remoto)
 * - Configure OPEN_SEO_URL no .env
 * - Configure OPEN_SEO_API_KEY para autenticação
 */

import fetch from 'node-fetch';
import { exec, spawn } from 'child_process';
import { promisify } from 'util';
import { existsSync, mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';

const execAsync = promisify(exec);

export default {
  name: 'open_seo',
  description: 'Realiza análise SEO completa de sites e páginas. Alternativa open-source ao Semrush e Ahrefs. Permite análise de palavras-chave, backlinks, concorrentes e mais.',
  parameters: {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        description: 'Ação a ser executada',
        enum: [
          'analyze_site',       // Analisar site completo
          'analyze_page',       // Analisar página específica
          'keyword_research',   // Pesquisa de palavras-chave
          'keyword_difficulty', // Dificuldade de palavra-chave
          'backlink_analysis',  // Análise de backlinks
          'competitor_analysis', // Análise de concorrentes
          'site_audit',         // Auditoria de site
          'rank_tracking',      // Acompanhamento de ranking
          'content_analysis',   // Análise de conteúdo
          'install',            // Instalar localmente
          'start',              // Iniciar servidor
          'stop',               // Parar servidor
          'check_status',       // Verificar status
        ],
        required: true,
      },
      
      // Parâmetros de análise
      url: {
        type: 'string',
        description: 'URL do site ou página a ser analisada',
      },
      keyword: {
        type: 'string',
        description: 'Palavra-chave para pesquisa',
      },
      keywords: {
        type: 'array',
        description: 'Lista de palavras-chave para análise',
        items: { type: 'string' },
      },
      
      // Filtros
      country: {
        type: 'string',
        description: 'País para análise (código ISO)',
        default: 'BR',
      },
      language: {
        type: 'string',
        description: 'Idioma para análise',
        default: 'pt-BR',
      },
      
      // Análise de conteúdo
      content: {
        type: 'string',
        description: 'Conteúdo para análise (HTML ou texto)',
      },
      
      // Concorrentes
      competitors: {
        type: 'array',
        description: 'Lista de URLs de concorrentes',
        items: { type: 'string' },
      },
      
      // Configuração de servidor
      port: {
        type: 'number',
        description: 'Porta do servidor',
        default: 8080,
      },
      install_path: {
        type: 'string',
        description: 'Caminho para instalação',
        default: 'external/open-seo',
      },
      
      // Output
      output_path: {
        type: 'string',
        description: 'Caminho para salvar relatório',
      },
    },
    required: ['action'],
  },

  async execute(params) {
    const { action } = params;
    const baseUrl = process.env.OPEN_SEO_URL || 'http://localhost:8080';
    const apiKey = process.env.OPEN_SEO_API_KEY;

    try {
      switch (action) {
        case 'analyze_site':
          return await analyzeSite(params, apiKey, baseUrl);

        case 'analyze_page':
          return await analyzePage(params, apiKey, baseUrl);

        case 'keyword_research':
          return await keywordResearch(params, apiKey, baseUrl);

        case 'keyword_difficulty':
          return await keywordDifficulty(params, apiKey, baseUrl);

        case 'backlink_analysis':
          return await backlinkAnalysis(params, apiKey, baseUrl);

        case 'competitor_analysis':
          return await competitorAnalysis(params, apiKey, baseUrl);

        case 'site_audit':
          return await siteAudit(params, apiKey, baseUrl);

        case 'rank_tracking':
          return await rankTracking(params, apiKey, baseUrl);

        case 'content_analysis':
          return await contentAnalysis(params, apiKey, baseUrl);

        case 'install':
          return await installOpenSeo(params);

        case 'start':
          return await startOpenSeo(params);

        case 'stop':
          return await stopOpenSeo();

        case 'check_status':
          return await checkOpenSeoStatus(baseUrl);

        default:
          return { error: `Ação desconhecida: ${action}` };
      }
    } catch (err) {
      return {
        error: `Não foi possível executar ação no Open SEO: ${err.message}`,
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
 * Analisa um site completo
 */
async function analyzeSite(params, apiKey, baseUrl) {
  const { url, country = 'BR', language = 'pt-BR', output_path } = params;

  if (!url) {
    return { error: 'url é obrigatório para action: "analyze_site"' };
  }

  const payload = {
    url,
    country,
    language,
    analysis_type: 'full',
  };

  const headers = {
    'Content-Type': 'application/json',
    'User-Agent': 'SamuelAI/1.0',
  };

  if (apiKey) {
    headers['Authorization'] = `Bearer ${apiKey}`;
  }

  const response = await fetch(`${baseUrl}/api/v1/analyze/site`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errorText = await response.text();
    return {
      error: `Erro ao analisar site: ${response.status}`,
      details: errorText,
    };
  }

  const data = await response.json();

  // Salvar relatório se solicitado
  if (output_path) {
    saveReport(data, output_path);
  }

  return {
    success: true,
    url,
    domain: data.domain,
    authority_score: data.authority_score,
    traffic_estimate: data.traffic_estimate,
    backlinks: data.backlinks,
    referring_domains: data.referring_domains,
    top_keywords: data.top_keywords,
    issues: data.issues,
    recommendations: data.recommendations,
    message: `Análise do site ${url} concluída!`,
  };
}

/**
 * Analisa uma página específica
 */
async function analyzePage(params, apiKey, baseUrl) {
  const { url, keyword, country = 'BR', language = 'pt-BR' } = params;

  if (!url) {
    return { error: 'url é obrigatório para action: "analyze_page"' };
  }

  const payload = {
    url,
    country,
    language,
    target_keyword: keyword,
  };

  const headers = {
    'Content-Type': 'application/json',
    'User-Agent': 'SamuelAI/1.0',
  };

  if (apiKey) {
    headers['Authorization'] = `Bearer ${apiKey}`;
  }

  const response = await fetch(`${baseUrl}/api/v1/analyze/page`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errorText = await response.text();
    return {
      error: `Erro ao analisar página: ${response.status}`,
      details: errorText,
    };
  }

  const data = await response.json();

  return {
    success: true,
    url,
    title: data.title,
    meta_description: data.meta_description,
    headings: data.headings,
    content_length: data.content_length,
    keyword_density: data.keyword_density,
    readability_score: data.readability_score,
    seo_score: data.seo_score,
    issues: data.issues,
    recommendations: data.recommendations,
    message: `Análise da página ${url} concluída!`,
  };
}

/**
 * Pesquisa de palavras-chave
 */
async function keywordResearch(params, apiKey, baseUrl) {
  const { keyword, keywords, country = 'BR', language = 'pt-BR', competitors } = params;

  if (!keyword && (!keywords || keywords.length === 0)) {
    return { error: 'Informe keyword ou keywords para pesquisa' };
  }

  const payload = {
    keywords: keyword ? [keyword, ...(keywords || [])] : keywords,
    country,
    language,
    competitors,
  };

  const headers = {
    'Content-Type': 'application/json',
    'User-Agent': 'SamuelAI/1.0',
  };

  if (apiKey) {
    headers['Authorization'] = `Bearer ${apiKey}`;
  }

  const response = await fetch(`${baseUrl}/api/v1/keywords/research`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errorText = await response.text();
    return {
      error: `Erro na pesquisa de palavras-chave: ${response.status}`,
      details: errorText,
    };
  }

  const data = await response.json();

  return {
    success: true,
    keywords: data.keywords || [],
    total_results: data.total_results || 0,
    message: `${data.keywords?.length || 0} resultados de palavras-chave encontradas`,
  };
}

/**
 * Dificuldade de palavra-chave
 */
async function keywordDifficulty(params, apiKey, baseUrl) {
  const { keyword, country = 'BR' } = params;

  if (!keyword) {
    return { error: 'keyword é obrigatório para action: "keyword_difficulty"' };
  }

  const payload = {
    keyword,
    country,
  };

  const headers = {
    'Content-Type': 'application/json',
    'User-Agent': 'SamuelAI/1.0',
  };

  if (apiKey) {
    headers['Authorization'] = `Bearer ${apiKey}`;
  }

  const response = await fetch(`${baseUrl}/api/v1/keywords/difficulty`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errorText = await response.text();
    return {
      error: `Erro ao verificar dificuldade: ${response.status}`,
      details: errorText,
    };
  }

  const data = await response.json();

  return {
    success: true,
    keyword,
    difficulty_score: data.difficulty_score,
    competition: data.competition,
    search_volume: data.search_volume,
    cpc: data.cpc,
    difficulty_level: data.difficulty_level,
    recommendation: data.recommendation,
  };
}

/**
 * Análise de backlinks
 */
async function backlinkAnalysis(params, apiKey, baseUrl) {
  const { url, country = 'BR' } = params;

  if (!url) {
    return { error: 'url é obrigatório para action: "backlink_analysis"' };
  }

  const payload = {
    url,
    country,
    limit: 100,
  };

  const headers = {
    'Content-Type': 'application/json',
    'User-Agent': 'SamuelAI/1.0',
  };

  if (apiKey) {
    headers['Authorization'] = `Bearer ${apiKey}`;
  }

  const response = await fetch(`${baseUrl}/api/v1/backlinks/analyze`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errorText = await response.text();
    return {
      error: `Erro na análise de backlinks: ${response.status}`,
      details: errorText,
    };
  }

  const data = await response.json();

  return {
    success: true,
    url,
    total_backlinks: data.total_backlinks,
    referring_domains: data.referring_domains,
    backlinks: data.backlinks || [],
    anchor_texts: data.anchor_texts,
    domain_authority: data.domain_authority,
    spam_score: data.spam_score,
    message: `Análise de backlinks para ${url} concluída!`,
  };
}

/**
 * Análise de concorrentes
 */
async function competitorAnalysis(params, apiKey, baseUrl) {
  const { url, competitors = [], country = 'BR' } = params;

  if (!url && competitors.length === 0) {
    return { error: 'Informe url ou competitors para análise' };
  }

  const payload = {
    site_url: url,
    competitors,
    country,
  };

  const headers = {
    'Content-Type': 'application/json',
    'User-Agent': 'SamuelAI/1.0',
  };

  if (apiKey) {
    headers['Authorization'] = `Bearer ${apiKey}`;
  }

  const response = await fetch(`${baseUrl}/api/v1/competitors/analyze`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errorText = await response.text();
    return {
      error: `Erro na análise de concorrentes: ${response.status}`,
      details: errorText,
    };
  }

  const data = await response.json();

  return {
    success: true,
    site_url: url,
    competitors: data.competitors || [],
    comparison: data.comparison,
    opportunities: data.opportunities,
    gaps: data.gaps,
    message: `Análise de concorrentes concluída!`,
  };
}

/**
 * Auditoria de site
 */
async function siteAudit(params, apiKey, baseUrl) {
  const { url, output_path } = params;

  if (!url) {
    return { error: 'url é obrigatório para action: "site_audit"' };
  }

  const payload = {
    url,
    audit_type: 'full',
  };

  const headers = {
    'Content-Type': 'application/json',
    'User-Agent': 'SamuelAI/1.0',
  };

  if (apiKey) {
    headers['Authorization'] = `Bearer ${apiKey}`;
  }

  const response = await fetch(`${baseUrl}/api/v1/audit/site`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errorText = await response.text();
    return {
      error: `Erro na auditoria: ${response.status}`,
      details: errorText,
    };
  }

  const data = await response.json();

  // Salvar relatório se solicitado
  if (output_path) {
    saveReport(data, output_path);
  }

  return {
    success: true,
    url,
    score: data.score,
    total_issues: data.total_issues,
    critical_issues: data.critical_issues,
    warnings: data.warnings,
    notices: data.notices,
    categories: data.categories,
    recommendations: data.recommendations,
    message: `Auditoria do site ${url} concluída! Score: ${data.score}/100`,
  };
}

/**
 * Acompanhamento de ranking
 */
async function rankTracking(params, apiKey, baseUrl) {
  const { url, keywords, country = 'BR' } = params;

  if (!url || !keywords || keywords.length === 0) {
    return { error: 'Informe url e keywords para acompanhamento' };
  }

  const payload = {
    site_url: url,
    keywords,
    country,
  };

  const headers = {
    'Content-Type': 'application/json',
    'User-Agent': 'SamuelAI/1.0',
  };

  if (apiKey) {
    headers['Authorization'] = `Bearer ${apiKey}`;
  }

  const response = await fetch(`${baseUrl}/api/v1/ranking/track`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errorText = await response.text();
    return {
      error: `Erro no acompanhamento: ${response.status}`,
      details: errorText,
    };
  }

  const data = await response.json();

  return {
    success: true,
    site_url: url,
    keywords: data.keywords || [],
    tracking_id: data.tracking_id,
    message: `Acompanhamento de ${keywords.length} palavras-chave iniciado para ${url}`,
  };
}

/**
 * Análise de conteúdo
 */
async function contentAnalysis(params, apiKey, baseUrl) {
  const { content, keyword, url, language = 'pt-BR' } = params;

  if (!content && !url) {
    return { error: 'Informe content ou url para análise' };
  }

  const payload = {
    content,
    url,
    target_keyword: keyword,
    language,
  };

  const headers = {
    'Content-Type': 'application/json',
    'User-Agent': 'SamuelAI/1.0',
  };

  if (apiKey) {
    headers['Authorization'] = `Bearer ${apiKey}`;
  }

  const response = await fetch(`${baseUrl}/api/v1/content/analyze`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errorText = await response.text();
    return {
      error: `Erro na análise de conteúdo: ${response.status}`,
      details: errorText,
    };
  }

  const data = await response.json();

  return {
    success: true,
    content_length: data.content_length,
    readability_score: data.readability_score,
    keyword_usage: data.keyword_usage,
    seo_optimization: data.seo_optimization,
    suggestions: data.suggestions,
    sentiment: data.sentiment,
    entities: data.entities,
    message: 'Análise de conteúdo concluída!',
  };
}

/**
 * Instala Open SEO localmente
 */
async function installOpenSeo(params) {
  const installPath = params.install_path || join(process.cwd(), 'external/open-seo');

  // Verificar se já está instalado
  if (existsSync(join(installPath, 'package.json'))) {
    return {
      success: true,
      message: 'Open SEO já está instalado!',
      path: installPath,
      next_steps: [
        '1. Inicie o servidor: action: "start"',
        '2. Acesse http://localhost:8080',
        '3. Use action: "analyze_site" para analisar um site',
      ],
    };
  }

  // Criar diretório
  if (!existsSync(installPath)) {
    mkdirSync(installPath, { recursive: true });
  }

  // Clonar repositório
  const cloneResult = await execAsync('git clone https://github.com/every-app/open-seo.git .', {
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
    message: 'Open SEO instalado com sucesso!',
    path: installPath,
    next_steps: [
      '1. Configure .env no diretório do projeto',
      '2. Inicie o servidor: action: "start" ou npm run dev',
      '3. Acesse http://localhost:8080',
    ],
  };
}

/**
 * Inicia Open SEO
 */
async function startOpenSeo(params) {
  const installPath = params.install_path || join(process.cwd(), 'external/open-seo');
  const port = params.port || 8080;

  if (!existsSync(join(installPath, 'package.json'))) {
    return {
      error: 'Open SEO não está instalado. Use action: "install" primeiro.',
      path: installPath,
    };
  }

  // Verificar se já está rodando
  try {
    const status = await checkOpenSeoStatus(`http://localhost:${port}`);
    if (status.success && status.running) {
      return {
        success: true,
        message: 'Open SEO já está rodando!',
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
    console.log(`[OpenSEO] ${data.toString()}`);
  });

  npmProcess.stderr.on('data', (data) => {
    console.error(`[OpenSEO Error] ${data.toString()}`);
  });

  // Aguardar um pouco para verificar se subiu
  await new Promise(resolve => setTimeout(resolve, 8000));

  // Verificar se está rodando
  try {
    const status = await checkOpenSeoStatus(`http://localhost:${port}`);
    if (status.success && status.running) {
      // Salvar PID para poder parar depois
      global.openSeoProcess = npmProcess;

      return {
        success: true,
        message: 'Open SEO iniciado com sucesso!',
        url: `http://localhost:${port}`,
        pid: npmProcess.pid,
        port,
      };
    }
  } catch (err) {
    npmProcess.kill();
    throw new Error(`Falha ao iniciar Open SEO: ${err.message}`);
  }

  npmProcess.kill();
  throw new Error('Open SEO não respondeu após iniciar. Verifique os logs.');
}

/**
 * Para Open SEO
 */
async function stopOpenSeo() {
  if (global.openSeoProcess) {
    global.openSeoProcess.kill();
    global.openSeoProcess = null;

    return {
      success: true,
      message: 'Open SEO parado com sucesso!',
    };
  }

  // Tentar matar processo pela porta
  try {
    const { stdout } = await execAsync(`lsof -i :8080`, { encoding: 'utf8' });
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
    message: 'Nenhum processo do Open SEO encontrado para parar.',
  };
}

/**
 * Verifica status do Open SEO
 */
async function checkOpenSeoStatus(url) {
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
 * Salva relatório em arquivo
 */
function saveReport(data, outputPath) {
  try {
    const outputDir = outputPath.replace(/\\[^\\]*$/, '');
    if (!existsSync(outputDir)) {
      mkdirSync(outputDir, { recursive: true });
    }

    writeFileSync(outputPath, JSON.stringify(data, null, 2), 'utf8');
    return true;
  } catch (err) {
    console.warn('Não foi possível salvar relatório:', err.message);
    return false;
  }
}
