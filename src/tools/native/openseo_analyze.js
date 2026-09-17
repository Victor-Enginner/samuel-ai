/**
 * Tool: openseo_analyze
 * Análise SEO com OpenSEO
 * 
 * OpenSEO é uma plataforma SEO open-source alternativa ao Semrush e Ahrefs
 * Site: https://openseo.so/
 * GitHub: https://github.com/every-app/open-seo
 * 
 * Requisitos:
 * - OpenSEO deve estar rodando (local ou remoto)
 * - Configure OPENSEO_URL no .env (ex: http://localhost:3002)
 * - Configure OPENSEO_API_KEY se usar autenticação
 */

import fetch from 'node-fetch';

export default {
  name: 'openseo_analyze',
  description: 'Realiza análise SEO abrangente usando OpenSEO. Permite analisar palavras-chave, backlinks, concorrentes e visibilidade.',
  parameters: {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        description: 'Tipo de análise a ser realizada',
        enum: [
          'keyword_research',      // Pesquisa de palavras-chave
          'backlink_analysis',     // Análise de backlinks
          'competitor_analysis',   // Análise de concorrentes
          'rank_tracking',         // Acompanhamento de rank
          'site_audit',            // Auditoria do site
          'ai_visibility',         // Visibilidade em IA
          'content_analysis',       // Análise de conteúdo
        ],
        required: true,
      },
      query: {
        type: 'string',
        description: 'Palavra-chave, URL ou termo de pesquisa (depende da ação)',
      },
      url: {
        type: 'string',
        description: 'URL do site ou página para analisar',
      },
      competitor_urls: {
        type: 'array',
        description: 'Lista de URLs de concorrentes para comparar',
        items: { type: 'string' },
      },
      country: {
        type: 'string',
        description: 'País para a análise (código ISO, ex: "US", "BR")',
        default: 'US',
      },
      language: {
        type: 'string',
        description: 'Idioma para a análise (código ISO, ex: "en", "pt")',
        default: 'en',
      },
      depth: {
        type: 'string',
        description: 'Profundidade da análise',
        enum: ['quick', 'standard', 'deep'],
        default: 'standard',
      },
    },
    required: ['action'],
  },

  async execute({ 
    action, 
    query, 
    url, 
    competitor_urls = [], 
    country = 'US', 
    language = 'en', 
    depth = 'standard' 
  }) {
    const openSeoUrl = process.env.OPENSEO_URL || 'http://localhost:3002';
    const apiKey = process.env.OPENSEO_API_KEY;

    try {
      // Montar a URL da API
      let apiUrl = `${openSeoUrl}/api/v1/${action}`;

      // Montar o payload
      const payload = {
        country,
        language,
        depth,
      };

      if (query) {
        payload.query = query;
      }

      if (url) {
        payload.url = url;
      }

      if (competitor_urls && competitor_urls.length > 0) {
        payload.competitor_urls = competitor_urls;
      }

      const headers = {
        'Content-Type': 'application/json',
        'User-Agent': 'SamuelAI/1.0',
      };

      if (apiKey) {
        headers['Authorization'] = `Bearer ${apiKey}`;
      }

      const response = await fetch(apiUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        const errorText = await response.text();
        let errorMsg = `Erro na API do OpenSEO: ${response.status}`;
        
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

      // Formatar a resposta com base na ação
      let formattedResponse = formatResponse(action, data);

      return {
        success: true,
        action,
        ...formattedResponse,
        metadata: {
          time: data.time,
          timestamp: new Date().toISOString(),
        },
      };

    } catch (err) {
      return {
        error: `Não foi possível executar análise no OpenSEO: ${err.message}`,
        url: process.env.OPENSEO_URL,
        action,
        instructions: '1. Inicie o OpenSEO
2. Configure no .env: OPENSEO_URL=http://localhost:3002
3. Opcional: OPENSEO_API_KEY=sua_chave',
      };
    }
  },
};

/**
 * Formata a resposta com base no tipo de ação
 */
function formatResponse(action, data) {
  const defaultResponse = {
    raw_data: data,
    summary: data.summary || 'Análise concluída com sucesso',
  };

  switch (action) {
    case 'keyword_research':
      return {
        keywords: data.keywords || [],
        search_volume: data.search_volume || [],
        difficulty: data.difficulty || [],
        suggestions: data.suggestions || [],
        clusters: data.clusters || [],
        ...defaultResponse,
      };

    case 'backlink_analysis':
      return {
        backlinks: data.backlinks || [],
        referring_domains: data.referring_domains || [],
        domain_authority: data.domain_authority,
        anchor_texts: data.anchor_texts || [],
        toxic_links: data.toxic_links || [],
        ...defaultResponse,
      };

    case 'competitor_analysis':
      return {
        competitors: data.competitors || [],
        gap_analysis: data.gap_analysis || [],
        opportunities: data.opportunities || [],
        threats: data.threats || [],
        ...defaultResponse,
      };

    case 'rank_tracking':
      return {
        rankings: data.rankings || [],
        changes: data.changes || [],
        visibility: data.visibility,
        average_position: data.average_position,
        ...defaultResponse,
      };

    case 'site_audit':
      return {
        issues: data.issues || [],
        errors: data.errors || [],
        warnings: data.warnings || [],
        score: data.score,
        performance: data.performance || [],
        seo_score: data.seo_score,
        accessibility: data.accessibility || [],
        ...defaultResponse,
      };

    case 'ai_visibility':
      return {
        visibility_score: data.visibility_score,
        ai_snippets: data.ai_snippets || [],
        featured_snippets: data.featured_snippets || [],
        knowledge_graph: data.knowledge_graph || [],
        ...defaultResponse,
      };

    case 'content_analysis':
      return {
        content_score: data.content_score,
        readability: data.readability || [],
        seo_optimization: data.seo_optimization || [],
        keyword_usage: data.keyword_usage || [],
        improvements: data.improvements || [],
        ...defaultResponse,
      };

    default:
      return defaultResponse;
  }
}
