/**
 * Tool: open_seo
 * Otimizacao SEO com Open SEO
 * 
 * Open SEO e uma suite de ferramentas de otimizacao para mecanismos de busca
 * Site: https://github.com/every-app/open-seo
 * 
 * Requisitos:
 * - Configure OPEN_SEO_URL no .env (ex: http://localhost:8080)
 * - Configure OPEN_SEO_API_KEY para autenticacao
 */

import fetch from 'node-fetch';

export default {
  name: 'open_seo',
  description: 'Ferramentas de analise e otimizacao SEO usando Open SEO. Analisa paginas, sugere melhorias, rastreia posicionamento e mais.',
  parameters: {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        description: 'Acao a ser executada',
        enum: [
          // Page Analysis
          'analyze_page',        // Analisa uma pagina para problemas SEO
          'bulk_analyze',        // Analisa varias paginas
          'get_page_score',      // Obtem pontuacao SEO de uma pagina
          
          // Content Optimization
          'optimize_content',    // Otimiza conteudo para SEO
          'suggest_keywords',    // Sugere palavras-chave
          'generate_metadata',   // Gera metadados otimizados
          'analyze_readability', // Analisa legibilidade
          
          // Technical SEO
          'check_technical',     // Verifica problemas tecnicos
          'audit_site',          // Auditoria completa do site
          'check_links',         // Verifica links quebrados
          'check_mobile',        // Verifica compatibilidade mobile
          'check_speed',         // Verifica velocidade de carregamento
          
          // Keyword Research
          'keyword_research',    // Pesquisa de palavras-chave
          'get_search_volume',   // Obtem volume de busca
          'analyze_competition', // Analisa concorrencia
          'find_opportunities',  // Encontra oportunidades de palavras-chave
          
          // Backlinks
          'analyze_backlinks',   // Analisa backlinks
          'check_domain_authority', // Verifica autoridade do dominio
          'find_link_opportunities', // Encontra oportunidades de links
          
          // Ranking Tracking
          'track_rankings',      // Rastreia posicionamento
          'get_rankings',        // Obtem posicionamentos atuais
          'compare_rankings',    // Compara posicionamentos no tempo
          
          // Site Management
          'add_site',            // Adiciona um site para monitoramento
          'update_site',          // Atualiza configuracoes do site
          'list_sites',           // Lista sites monitorados
          'delete_site',          // Remove um site
          
          // Utilities
          'get_health',          // Verifica health do servico
          'get_stats',           // Obtem estatisticas
        ],
        required: true,
      },
      
      // Page parameters
      url: {
        type: 'string',
        description: 'URL da pagina para analise',
      },
      urls: {
        type: 'array',
        description: 'Lista de URLs para analise em batch',
        items: { type: 'string' },
      },
      html: {
        type: 'string',
        description: 'HTML da pagina (alternativa ao URL)',
      },
      
      // Content parameters
      content: {
        type: 'string',
        description: 'Conteudo para otimizar',
      },
      target_keywords: {
        type: 'array',
        description: 'Palavras-chave alvo',
        items: { type: 'string' },
      },
      title: {
        type: 'string',
        description: 'Titulo da pagina',
      },
      description: {
        type: 'string',
        description: 'Descricao da pagina',
      },
      
      // Site parameters
      site_id: {
        type: 'string',
        description: 'ID do site',
      },
      site_url: {
        type: 'string',
        description: 'URL base do site',
      },
      site_name: {
        type: 'string',
        description: 'Nome do site',
      },
      
      // Keyword parameters
      keyword: {
        type: 'string',
        description: 'Palavra-chave para pesquisar',
      },
      keywords: {
        type: 'array',
        description: 'Lista de palavras-chave',
        items: { type: 'string' },
      },
      country: {
        type: 'string',
        description: 'Pais para pesquisa de volume (ISO code)',
        default: 'US',
      },
      language: {
        type: 'string',
        description: 'Idioma para analise',
        default: 'en',
      },
      
      // Tracking parameters
      start_date: {
        type: 'string',
        description: 'Data de inicio para rastreamento (ISO date)',
      },
      end_date: {
        type: 'string',
        description: 'Data de termino para rastreamento (ISO date)',
      },
      
      // Filter parameters
      limit: {
        type: 'number',
        description: 'Limite de resultados',
        default: 10,
      },
      page: {
        type: 'number',
        description: 'Pagina de resultados',
        default: 1,
      },
      
      // Optimization parameters
      content_length: {
        type: 'string',
        description: 'Tamanho do conteudo',
        enum: ['short', 'medium', 'long'],
      },
      content_type: {
        type: 'string',
        description: 'Tipo do conteudo',
        enum: ['blog', 'product', 'landing', 'article', 'page'],
      },
    },
    required: ['action'],
  },

  async execute(params) {
    const { action } = params;
    const openSeoUrl = process.env.OPEN_SEO_URL || 'http://localhost:8080';
    const apiKey = process.env.OPEN_SEO_API_KEY;

    if (!apiKey && action !== 'get_health' && action !== 'get_stats') {
      return {
        error: 'OPEN_SEO_API_KEY nao configurado no .env. Configure sua chave API do Open SEO.',
        instructions: '1. Obtenha sua chave no painel do Open SEO\n2. Adicione ao .env: OPEN_SEO_API_KEY=sua_chave_aqui\n3. Configure OPEN_SEO_URL se nao for localhost',
      };
    }

    try {
      let apiUrl = '';
      let method = 'GET';
      let payload = {};

      // Extrai parametros especificos
      const {
        url, urls, html,
        content, target_keywords, title, description,
        site_id, site_url, site_name,
        keyword, keywords, country = 'US', language = 'en',
        start_date, end_date,
        limit = 10, page = 1,
        content_length, content_type,
      } = params;

      switch (action) {
        // ==================== PAGE ANALYSIS ====================
        case 'analyze_page':
          if (!url && !html) return { error: 'Informe url ou html para analise.' };
          apiUrl = `${openSeoUrl}/api/v1/analyze`;
          method = 'POST';
          payload = { url, html };
          break;

        case 'bulk_analyze':
          if (!urls || urls.length === 0) return { error: 'Informe urls (array) para analise em batch.' };
          apiUrl = `${openSeoUrl}/api/v1/analyze/bulk`;
          method = 'POST';
          payload = { urls };
          break;

        case 'get_page_score':
          if (!url) return { error: 'Informe url para obter pontuacao.' };
          apiUrl = `${openSeoUrl}/api/v1/score?url=${encodeURIComponent(url)}`;
          break;

        // ==================== CONTENT OPTIMIZATION ====================
        case 'optimize_content':
          if (!content) return { error: 'Informe content para otimizar.' };
          apiUrl = `${openSeoUrl}/api/v1/optimize`;
          method = 'POST';
          payload = {
            content,
            keywords: target_keywords,
            title,
            description,
            content_length,
            content_type,
          };
          break;

        case 'suggest_keywords':
          if (!content) return { error: 'Informe content para sugerir palavras-chave.' };
          apiUrl = `${openSeoUrl}/api/v1/keywords/suggest`;
          method = 'POST';
          payload = {
            content,
            title,
            limit: limit * 5, // Padrao: sugerir mais palavras
          };
          break;

        case 'generate_metadata':
          if (!content) return { error: 'Informe content para gerar metadados.' };
          apiUrl = `${openSeoUrl}/api/v1/metadata/generate`;
          method = 'POST';
          payload = {
            content,
            target_keywords,
            title,
            description,
          };
          break;

        case 'analyze_readability':
          if (!content && !url) return { error: 'Informe content ou url para analise.' };
          apiUrl = `${openSeoUrl}/api/v1/readability`;
          method = 'POST';
          payload = { content, url };
          break;

        // ==================== TECHNICAL SEO ====================
        case 'check_technical':
          if (!url) return { error: 'Informe url para verificacao tecnica.' };
          apiUrl = `${openSeoUrl}/api/v1/technical?url=${encodeURIComponent(url)}`;
          break;

        case 'audit_site':
          if (!site_url) return { error: 'Informe site_url para auditoria.' };
          apiUrl = `${openSeoUrl}/api/v1/audit`;
          method = 'POST';
          payload = { url: site_url };
          break;

        case 'check_links':
          if (!url) return { error: 'Informe url para verificar links.' };
          apiUrl = `${openSeoUrl}/api/v1/links/check?url=${encodeURIComponent(url)}`;
          break;

        case 'check_mobile':
          if (!url) return { error: 'Informe url para verificar compatibilidade mobile.' };
          apiUrl = `${openSeoUrl}/api/v1/mobile?url=${encodeURIComponent(url)}`;
          break;

        case 'check_speed':
          if (!url) return { error: 'Informe url para verificar velocidade.' };
          apiUrl = `${openSeoUrl}/api/v1/speed?url=${encodeURIComponent(url)}`;
          break;

        // ==================== KEYWORD RESEARCH ====================
        case 'keyword_research':
          if (!keyword) return { error: 'Informe keyword para pesquisa.' };
          apiUrl = `${openSeoUrl}/api/v1/keywords/research`;
          method = 'POST';
          payload = {
            keyword,
            country,
            language,
            limit,
          };
          break;

        case 'get_search_volume':
          if (!keywords || keywords.length === 0) return { error: 'Informe keywords (array) para obter volume.' };
          apiUrl = `${openSeoUrl}/api/v1/keywords/volume`;
          method = 'POST';
          payload = {
            keywords,
            country,
            language,
          };
          break;

        case 'analyze_competition':
          if (!keyword) return { error: 'Informe keyword para analise de concorrencia.' };
          apiUrl = `${openSeoUrl}/api/v1/keywords/competition`;
          method = 'POST';
          payload = {
            keyword,
            country,
            limit,
          };
          break;

        case 'find_opportunities':
          if (!site_url) return { error: 'Informe site_url para encontrar oportunidades.' };
          apiUrl = `${openSeoUrl}/api/v1/keywords/opportunities`;
          method = 'POST';
          payload = {
            url: site_url,
            limit,
          };
          break;

        // ==================== BACKLINKS ====================
        case 'analyze_backlinks':
          if (!site_url) return { error: 'Informe site_url para analise de backlinks.' };
          apiUrl = `${openSeoUrl}/api/v1/backlinks?url=${encodeURIComponent(site_url)}`;
          break;

        case 'check_domain_authority':
          if (!site_url) return { error: 'Informe site_url para verificar autoridade.' };
          apiUrl = `${openSeoUrl}/api/v1/authority?url=${encodeURIComponent(site_url)}`;
          break;

        case 'find_link_opportunities':
          if (!site_url) return { error: 'Informe site_url para encontrar oportunidades de links.' };
          apiUrl = `${openSeoUrl}/api/v1/backlinks/opportunities?url=${encodeURIComponent(site_url)}`;
          if (limit) apiUrl += `&limit=${limit}`;
          break;

        // ==================== RANKING TRACKING ====================
        case 'track_rankings':
          if (!site_id || !keywords) return { error: 'Informe site_id e keywords para rastrear.' };
          apiUrl = `${openSeoUrl}/api/v1/rankings/track`;
          method = 'POST';
          payload = {
            site_id,
            keywords,
            country,
            start_date,
            end_date,
          };
          break;

        case 'get_rankings':
          if (!site_id) return { error: 'Informe site_id para obter posicionamentos.' };
          apiUrl = `${openSeoUrl}/api/v1/rankings?site_id=${site_id}`;
          if (start_date) apiUrl += `&start_date=${start_date}`;
          if (end_date) apiUrl += `&end_date=${end_date}`;
          if (limit) apiUrl += `&limit=${limit}`;
          if (page) apiUrl += `&page=${page}`;
          break;

        case 'compare_rankings':
          if (!site_id) return { error: 'Informe site_id para comparar posicionamentos.' };
          apiUrl = `${openSeoUrl}/api/v1/rankings/compare?site_id=${site_id}`;
          if (start_date) apiUrl += `&start_date=${start_date}`;
          if (end_date) apiUrl += `&end_date=${end_date}`;
          break;

        // ==================== SITE MANAGEMENT ====================
        case 'add_site':
          if (!site_url) return { error: 'Informe site_url para adicionar site.' };
          apiUrl = `${openSeoUrl}/api/v1/sites`;
          method = 'POST';
          payload = {
            url: site_url,
            name: site_name,
            country,
            language,
          };
          break;

        case 'update_site':
          if (!site_id) return { error: 'Informe site_id para atualizar.' };
          apiUrl = `${openSeoUrl}/api/v1/sites/${site_id}`;
          method = 'PATCH';
          payload = {
            name: site_name,
            url: site_url,
            country,
            language,
          };
          break;

        case 'list_sites':
          apiUrl = `${openSeoUrl}/api/v1/sites`;
          if (limit) apiUrl += `?limit=${limit}`;
          if (page) apiUrl += `${apiUrl.includes('?') ? '&' : '?'}page=${page}`;
          break;

        case 'delete_site':
          if (!site_id) return { error: 'Informe site_id para remover.' };
          apiUrl = `${openSeoUrl}/api/v1/sites/${site_id}`;
          method = 'DELETE';
          break;

        // ==================== UTILITIES ====================
        case 'get_health':
          apiUrl = `${openSeoUrl}/health`;
          break;

        case 'get_stats':
          apiUrl = `${openSeoUrl}/api/v1/stats`;
          break;

        default:
          return { error: `Acao desconhecida: ${action}` };
      }

      const headers = {
        'Content-Type': 'application/json',
        'User-Agent': 'SamuelAI/1.0',
      };

      if (apiKey) {
        headers['Authorization'] = `Bearer ${apiKey}`;
      }

      const response = await fetch(apiUrl, {
        method,
        headers,
        body: method !== 'GET' ? JSON.stringify(payload) : null,
      });

      if (!response.ok) {
        const errorText = await response.text();
        let errorMsg = `Erro na API do Open SEO: ${response.status}`;
        
        try {
          const errorData = JSON.parse(errorText);
          errorMsg = errorData.message || errorData.error || errorMsg;
        } catch (e) {
          errorMsg = errorText || errorMsg;
        }

        return {
          error: errorMsg,
          status: response.status,
        };
      }

      const data = await response.json();

      // Formatar resposta com base na acao
      return formatOpenSeoResponse(action, data);

    } catch (err) {
      return {
        error: `Nao foi possivel executar acao no Open SEO: ${err.message}`,
        action,
        url: process.env.OPEN_SEO_URL,
        instructions: '1. Inicie o Open SEO: npm run start\n2. Configure no .env: OPEN_SEO_URL=http://localhost:8080\n3. Obtenha OPEN_SEO_API_KEY no painel de administracao',
      };
    }
  },
};

/**
 * Formata a resposta com base na acao
 */
function formatOpenSeoResponse(action, data) {
  const defaultResponse = { success: true, data };

  // Page Analysis
  if (action.includes('analyze') || action.includes('score')) {
    switch (action) {
      case 'analyze_page':
        return {
          ...defaultResponse,
          issues: data.issues || [],
          warnings: data.warnings || [],
          score: data.score || data.overall_score,
          seo_score: data.seo_score,
          readability_score: data.readability_score,
          message: `Analise concluida. Pontuacao SEO: ${data.score || data.overall_score || 'N/A'}/100`,
        };
      case 'bulk_analyze':
        return {
          ...defaultResponse,
          results: data.results || data,
          average_score: data.average_score,
          count: data.count || data.length || 0,
        };
      case 'get_page_score':
        return {
          ...defaultResponse,
          score: data.score,
          breakdown: data.breakdown,
          recommendations: data.recommendations,
          message: `Pontuacao SEO: ${data.score}/100`,
        };
    }
  }

  // Content Optimization
  if (action.includes('optimize') || action.includes('keywords') || action.includes('metadata') || action.includes('readability')) {
    switch (action) {
      case 'optimize_content':
        return {
          ...defaultResponse,
          optimized_content: data.content,
          improvements: data.improvements,
          score: data.score,
          message: 'Conteudo otimizado com sucesso!',
        };
      case 'suggest_keywords':
        return {
          ...defaultResponse,
          keywords: data.keywords || [],
          primary: data.primary,
          secondary: data.secondary,
          count: data.count || data.length || 0,
        };
      case 'generate_metadata':
        return {
          ...defaultResponse,
          title: data.title,
          description: data.description,
          tags: data.tags,
          message: 'Metadados gerados com sucesso!',
        };
      case 'analyze_readability':
        return {
          ...defaultResponse,
          score: data.score,
          level: data.level,
          issues: data.issues,
          suggestions: data.suggestions,
          message: `Legibilidade: ${data.level} (Pontuacao: ${data.score}/100)`,
        };
    }
  }

  // Technical SEO
  if (action.includes('technical') || action.includes('audit') || action.includes('links') || action.includes('mobile') || action.includes('speed')) {
    switch (action) {
      case 'check_technical':
        return {
          ...defaultResponse,
          issues: data.issues || [],
          warnings: data.warnings || [],
          errors: data.errors || [],
          passed: data.passed || [],
          message: `Verificacao tecnica concluida. ${data.issues?.length || 0} problemas encontrado(s).`,
        };
      case 'audit_site':
        return {
          ...defaultResponse,
          pages: data.pages || [],
          issues: data.issues || [],
          statistics: data.statistics,
          message: 'Auditoria concluida!',
        };
      case 'check_links':
        return {
          ...defaultResponse,
          broken_links: data.broken || [],
          total_links: data.total,
          valid_links: data.valid || [],
          message: `Verificacao de links concluida. ${data.broken?.length || 0} links quebrados encontrado(s).`,
        };
      case 'check_mobile':
        return {
          ...defaultResponse,
          is_mobile_friendly: data.mobile_friendly,
          issues: data.issues || [],
          score: data.score,
          message: data.mobile_friendly ? 'Site compativel com mobile!' : 'Problemas de compatibilidade encontrados.',
        };
      case 'check_speed':
        return {
          ...defaultResponse,
          speed_score: data.score,
          metrics: data.metrics,
          suggestions: data.suggestions,
          message: `Velocidade: ${data.score}/100`,
        };
    }
  }

  // Keyword Research
  if (action.includes('keyword') || action.includes('competition') || action.includes('opportunities')) {
    switch (action) {
      case 'keyword_research':
        return {
          ...defaultResponse,
          keyword: data.keyword,
          search_volume: data.volume,
          difficulty: data.difficulty,
          competition: data.competition,
          suggestions: data.suggestions || [],
          message: `Pesquisa para "${data.keyword}": Volume ${data.volume || 0}, Dificuldade ${data.difficulty || 0}/100`,
        };
      case 'get_search_volume':
        return {
          ...defaultResponse,
          results: data.results || data,
          count: data.count || data.length || 0,
        };
      case 'analyze_competition':
        return {
          ...defaultResponse,
          competitors: data.competitors || [],
          analysis: data.analysis,
          message: `Analise de concorrencia para "${data.keyword}"`,
        };
      case 'find_opportunities':
        return {
          ...defaultResponse,
          opportunities: data.opportunities || [],
          count: data.count || data.length || 0,
          message: `${data.count || data.length || 0} oportunidades encontradas!`,
        };
    }
  }

  // Backlinks
  if (action.includes('backlinks') || action.includes('authority')) {
    switch (action) {
      case 'analyze_backlinks':
        return {
          ...defaultResponse,
          backlinks: data.backlinks || [],
          total: data.total,
          domains: data.domains || [],
          authority_score: data.authority,
          message: `Analise de backlinks concluida. ${data.total || 0} backlinks encontrado(s).`,
        };
      case 'check_domain_authority':
        return {
          ...defaultResponse,
          authority: data.authority,
          score: data.score,
          metrics: data.metrics,
          message: `Autoridade do dominio: ${data.authority || data.score || 'N/A'}`,
        };
      case 'find_link_opportunities':
        return {
          ...defaultResponse,
          opportunities: data.opportunities || [],
          count: data.count || data.length || 0,
        };
    }
  }

  // Ranking Tracking
  if (action.includes('rankings') || action.includes('track')) {
    switch (action) {
      case 'track_rankings':
        return {
          ...defaultResponse,
          tracking_id: data.id,
          message: 'Rastreamento de posicionamento iniciado!',
        };
      case 'get_rankings':
        return {
          ...defaultResponse,
          rankings: data.rankings || data,
          site_id: data.site_id,
          count: data.count || data.length || 0,
        };
      case 'compare_rankings':
        return {
          ...defaultResponse,
          comparison: data.comparison,
          changes: data.changes,
          message: 'Comparacao de posicionamentos concluida.',
        };
    }
  }

  // Site Management
  if (action.includes('site')) {
    switch (action) {
      case 'add_site':
        return {
          ...defaultResponse,
          site: data,
          site_id: data.id,
          message: 'Site adicionado para monitoramento!',
        };
      case 'update_site':
        return {
          ...defaultResponse,
          site: data,
          message: 'Site atualizado com sucesso!',
        };
      case 'list_sites':
        return {
          ...defaultResponse,
          sites: data.sites || data,
          count: data.count || data.length || 0,
        };
      case 'delete_site':
        return {
          ...defaultResponse,
          message: 'Site removido do monitoramento!',
        };
    }
  }

  // Utilities
  switch (action) {
    case 'get_health':
      return {
        ...defaultResponse,
        status: data.status,
        version: data.version,
        uptime: data.uptime,
        message: 'Servico Open SEO esta funcionando corretamente.',
      };
    case 'get_stats':
      return {
        ...defaultResponse,
        stats: data,
        message: 'Estatisticas carregadas com sucesso!',
      };
    default:
      return defaultResponse;
  }
}
