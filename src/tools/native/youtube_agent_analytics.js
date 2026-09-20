/**
 * Tool: youtube_agent_analytics
 * Analise de desempenho do canal YouTube usando o YouTube Automation Agent
 * 
 * YouTube Automation Agent e um sistema completo de automação de canal do YouTube com IA
 * Site: https://github.com/darkzOGx/youtube-automation-agent
 * 
 * Esta tool permite analisar metricas de desempenho, visualizacoes, engajamento,
 * melhorar estrategias e tomar decisoes baseadas em dados
 * 
 * Requisitos:
 * - YouTube Automation Agent instalado e em execucao
 * - YouTube Data API configurada
 */

import fetch from 'node-fetch';

const DEFAULT_URL = 'http://localhost:3456';
const DEFAULT_TIMEOUT = 30000;

export default {
  name: 'youtube_agent_analytics',
  description: 'Analise de desempenho e metricas do canal YouTube usando o YouTube Automation Agent. Permite obter estatisticas, analisar tendencias, comparar videos e gerar relatorios detalhados.',
  parameters: {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        description: 'Acao a ser executada',
        enum: [
          // Overview metrics
          'get_channel_overview',     // Visao geral do canal
          'get_channel_stats',        // Estatisticas basicas do canal
          'get_growth_metrics',       // Metricas de crescimento
          
          // Video analytics
          'get_video_analytics',      // Analise de um video especifico
          'get_top_videos',           // Videos mais populares
          'get_recent_videos',        // Videos recentes
          'compare_videos',          // Comparar dois videos
          'get_video_performance',    // Desempenho detalhado de video
          
          // Engagement metrics
          'get_engagement_metrics',   // Metricas de engajamento
          'get_like_dislike_ratio',   // Proporcao de likes/dislikes
          'get_comment_analytics',     // Analise de comentarios
          'get_share_analytics',       // Analise de compartilhamentos
          
          // Audience analytics
          'get_audience_demographics', // Demografia da audiencia
          'get_audience_retention',   // Retencao da audiencia
          'get_traffic_sources',      // Fontes de tra thalico
          'get_audience_geography',   // Geografia da audiencia
          
          // Revenue analytics (se disponivel)
          'get_revenue_estimate',     // Estimativa de receita
          'get_rpm',                  // RPM (Receita por Mil visualizacoes)
          'get_earnings_trend',      // Tendencia de ganhos
          
          // Time-based analytics
          'get_daily_stats',          // Estatisticas diarias
          'get_weekly_stats',        // Estatisticas semanais
          'get_monthly_stats',        // Estatisticas mensais
          'get_hourly_stats',        // Estatisticas por hora
          
          // Content analysis
          'analyze_content_performance', // Analisar desempenho do conteudo
          'get_best_performing_topics',  // Topicos com melhor desempenho
          'get_worst_performing_topics', // Topicos com pior desempenho
          'get_content_gaps',          // Lacunas de conteudo
          
          // Trend analysis
          'get_trending_topics',       // Topicos em tendencia
          'get_seasonal_trends',      // Tendencias sazonais
          'get_competitor_analysis',   // Analise de concorrentes
          
          // Recommendations
          'get_optimization_suggestions', // Sugestoes de otimizacao
          'get_content_suggestions',   // Sugestoes de conteudo
          'get_publishing_suggestions', // Sugestoes de publicacao
          'get_seo_suggestions',       // Sugestoes de SEO
          
          // Reports
          'generate_report',           // Gerar relatorio completo
          'generate_comparison_report', // Gerar relatorio comparativo
          'export_data',              // Exportar dados para CSV/JSON
          
          // Health check
          'health_check',             // Verificar se o servico esta funcionando
        ],
        required: true,
      },
      
      // Channel parameters
      channel_id: {
        type: 'string',
        description: 'ID do canal do YouTube (opcional, usa padrao se nao informado)',
      },
      
      // Video parameters
      video_id: {
        type: 'string',
        description: 'ID do video do YouTube',
      },
      video_ids: {
        type: 'array',
        description: 'Lista de IDs de videos para comparar ou analisar',
        items: { type: 'string' },
      },
      
      // Competitor parameters
      competitor_channel_id: {
        type: 'string',
        description: 'ID do canal do concorrente para analisar',
      },
      competitor_channel_ids: {
        type: 'array',
        description: 'Lista de IDs de canais de concorrentes',
        items: { type: 'string' },
      },
      
      // Time range parameters
      start_date: {
        type: 'string',
        description: 'Data inicial para analise (YYYY-MM-DD ou ISO 8601)',
      },
      end_date: {
        type: 'string',
        description: 'Data final para analise (YYYY-MM-DD ou ISO 8601)',
      },
      days: {
        type: 'number',
        description: 'Numero de dias para analisar (1-365)',
        default: 30,
      },
      
      // Topic parameters
      topic: {
        type: 'string',
        description: 'Topico para analisar',
      },
      topics: {
        type: 'array',
        description: 'Lista de topicos para analisar',
        items: { type: 'string' },
      },
      
      // Metric parameters
      metric: {
        type: 'string',
        description: 'Metrica especifica para analisar',
        enum: ['views', 'likes', 'dislikes', 'comments', 'subscribers', 'watch_time', 'ctr', 'impressions', 'revenue'],
      },
      metrics: {
        type: 'array',
        description: 'Lista de metricas para analisar',
        items: {
          type: 'string',
          enum: ['views', 'likes', 'dislikes', 'comments', 'subscribers', 'watch_time', 'ctr', 'impressions', 'revenue'],
        },
      },
      
      // Filter parameters
      limit: {
        type: 'number',
        description: 'Limite de resultados',
        default: 10,
      },
      sort_by: {
        type: 'string',
        description: 'Ordenar por',
        enum: ['views', 'likes', 'date', 'growth', 'engagement', 'revenue'],
        default: 'views',
      },
      sort_order: {
        type: 'string',
        description: 'Ordem de classificacao',
        enum: ['asc', 'desc'],
        default: 'desc',
      },
      
      // Report parameters
      report_type: {
        type: 'string',
        description: 'Tipo de relatorio',
        enum: ['summary', 'detailed', 'comparison', 'trends', 'recommendations'],
        default: 'summary',
      },
      report_format: {
        type: 'string',
        description: 'Formato do relatorio',
        enum: ['json', 'csv', 'pdf', 'html'],
        default: 'json',
      },
      
      // AI Analysis parameters
      ai_provider: {
        type: 'string',
        description: 'Provedor de IA para analise avancada',
        enum: ['groq', 'openrouter', 'openai', 'anthropic', 'local'],
        default: 'groq',
      },
      ai_model: {
        type: 'string',
        description: 'Modelo de IA para analise avancada',
        default: 'llama-3.1-70b-versatile',
      },
      
      // Include parameters
      include_estimates: {
        type: 'boolean',
        description: 'Incluir estimativas de receita',
        default: false,
      },
      include_competitors: {
        type: 'boolean',
        description: 'Incluir analise de concorrentes',
        default: false,
      },
      include_trends: {
        type: 'boolean',
        description: 'Incluir analise de tendencias',
        default: false,
      },
    },
    required: ['action'],
  },

  async execute(params) {
    const { action } = params;
    const youtubeAgentUrl = process.env.YOUTUBE_AGENT_URL || DEFAULT_URL;
    const apiKey = process.env.YOUTUBE_AGENT_API_KEY;
    
    // Para health_check, nao precisa de API key
    if (action !== 'health_check' && !apiKey) {
      return {
        error: 'YOUTUBE_AGENT_API_KEY nao configurado no .env. Configure a chave API do YouTube Automation Agent.',
        instructions: '1. Instale o YouTube Agent com a tool youtube_agent_install\n2. Configure a chave no .env: YOUTUBE_AGENT_API_KEY=sua_chave_aqui\n3. OU passe a chave como parametro',
      };
    }
    
    try {
      let apiUrl = '';
      let method = 'GET';
      let payload = {};
      
      // Extrai parametros especificos
      const {
        channel_id,
        video_id, video_ids,
        competitor_channel_id, competitor_channel_ids,
        start_date, end_date, days = 30,
        topic, topics,
        metric, metrics,
        limit = 10, sort_by = 'views', sort_order = 'desc',
        report_type = 'summary', report_format = 'json',
        ai_provider, ai_model,
        include_estimates = false, include_competitors = false, include_trends = false,
      } = params;
      
      switch (action) {
        // Overview metrics
        case 'get_channel_overview':
          apiUrl = `${youtubeAgentUrl}/api/v1/analytics/overview`;
          if (channel_id) apiUrl += `?channel_id=${channel_id}`;
          break;
        
        case 'get_channel_stats':
          apiUrl = `${youtubeAgentUrl}/api/v1/analytics/stats`;
          if (channel_id) apiUrl += `?channel_id=${channel_id}`;
          if (days) apiUrl += `${apiUrl.includes('?') ? '&' : '?'}days=${days}`;
          break;
        
        case 'get_growth_metrics':
          apiUrl = `${youtubeAgentUrl}/api/v1/analytics/growth`;
          if (channel_id) apiUrl += `?channel_id=${channel_id}`;
          if (start_date) apiUrl += `${apiUrl.includes('?') ? '&' : '?'}start_date=${start_date}`;
          if (end_date) apiUrl += `${apiUrl.includes('?') ? '&' : '?'}end_date=${end_date}`;
          break;
        
        // Video analytics
        case 'get_video_analytics':
          if (!video_id) return { error: 'Informe video_id.' };
          apiUrl = `${youtubeAgentUrl}/api/v1/analytics/videos/${video_id}`;
          if (days) apiUrl += `?days=${days}`;
          break;
        
        case 'get_top_videos':
          apiUrl = `${youtubeAgentUrl}/api/v1/analytics/top-videos`;
          if (channel_id) apiUrl += `?channel_id=${channel_id}`;
          if (limit) apiUrl += `${apiUrl.includes('?') ? '&' : '?'}limit=${limit}`;
          if (sort_by) apiUrl += `${apiUrl.includes('?') ? '&' : '?'}sort_by=${sort_by}`;
          if (start_date) apiUrl += `${apiUrl.includes('?') ? '&' : '?'}start_date=${start_date}`;
          if (end_date) apiUrl += `${apiUrl.includes('?') ? '&' : '?'}end_date=${end_date}`;
          break;
        
        case 'get_recent_videos':
          apiUrl = `${youtubeAgentUrl}/api/v1/analytics/recent-videos`;
          if (channel_id) apiUrl += `?channel_id=${channel_id}`;
          if (limit) apiUrl += `${apiUrl.includes('?') ? '&' : '?'}limit=${limit}`;
          break;
        
        case 'compare_videos':
          if (!video_ids || video_ids.length < 2) {
            return { error: 'Informe video_ids com pelo menos 2 videos para comparar.' };
          }
          apiUrl = `${youtubeAgentUrl}/api/v1/analytics/compare`;
          method = 'POST';
          payload = { video_ids };
          break;
        
        case 'get_video_performance':
          if (!video_id) return { error: 'Informe video_id.' };
          apiUrl = `${youtubeAgentUrl}/api/v1/analytics/videos/${video_id}/performance`;
          if (days) apiUrl += `?days=${days}`;
          break;
        
        // Engagement metrics
        case 'get_engagement_metrics':
          apiUrl = `${youtubeAgentUrl}/api/v1/analytics/engagement`;
          if (channel_id) apiUrl += `?channel_id=${channel_id}`;
          if (days) apiUrl += `${apiUrl.includes('?') ? '&' : '?'}days=${days}`;
          break;
        
        case 'get_like_dislike_ratio':
          if (!video_id) return { error: 'Informe video_id.' };
          apiUrl = `${youtubeAgentUrl}/api/v1/analytics/videos/${video_id}/likes`;
          break;
        
        case 'get_comment_analytics':
          if (!video_id) return { error: 'Informe video_id.' };
          apiUrl = `${youtubeAgentUrl}/api/v1/analytics/videos/${video_id}/comments`;
          break;
        
        case 'get_share_analytics':
          if (!video_id) return { error: 'Informe video_id.' };
          apiUrl = `${youtubeAgentUrl}/api/v1/analytics/videos/${video_id}/shares`;
          break;
        
        // Audience analytics
        case 'get_audience_demographics':
          apiUrl = `${youtubeAgentUrl}/api/v1/analytics/audience/demographics`;
          if (channel_id) apiUrl += `?channel_id=${channel_id}`;
          break;
        
        case 'get_audience_retention':
          if (!video_id) return { error: 'Informe video_id.' };
          apiUrl = `${youtubeAgentUrl}/api/v1/analytics/videos/${video_id}/retention`;
          break;
        
        case 'get_traffic_sources':
          apiUrl = `${youtubeAgentUrl}/api/v1/analytics/traffic-sources`;
          if (channel_id) apiUrl += `?channel_id=${channel_id}`;
          if (days) apiUrl += `${apiUrl.includes('?') ? '&' : '?'}days=${days}`;
          break;
        
        case 'get_audience_geography':
          apiUrl = `${youtubeAgentUrl}/api/v1/analytics/audience/geography`;
          if (channel_id) apiUrl += `?channel_id=${channel_id}`;
          break;
        
        // Revenue analytics
        case 'get_revenue_estimate':
          apiUrl = `${youtubeAgentUrl}/api/v1/analytics/revenue/estimate`;
          if (channel_id) apiUrl += `?channel_id=${channel_id}`;
          if (days) apiUrl += `${apiUrl.includes('?') ? '&' : '?'}days=${days}`;
          break;
        
        case 'get_rpm':
          apiUrl = `${youtubeAgentUrl}/api/v1/analytics/revenue/rpm`;
          if (channel_id) apiUrl += `?channel_id=${channel_id}`;
          break;
        
        case 'get_earnings_trend':
          apiUrl = `${youtubeAgentUrl}/api/v1/analytics/revenue/trend`;
          if (channel_id) apiUrl += `?channel_id=${channel_id}`;
          if (start_date) apiUrl += `${apiUrl.includes('?') ? '&' : '?'}start_date=${start_date}`;
          if (end_date) apiUrl += `${apiUrl.includes('?') ? '&' : '?'}end_date=${end_date}`;
          break;
        
        // Time-based analytics
        case 'get_daily_stats':
          apiUrl = `${youtubeAgentUrl}/api/v1/analytics/daily`;
          if (channel_id) apiUrl += `?channel_id=${channel_id}`;
          if (days) apiUrl += `${apiUrl.includes('?') ? '&' : '?'}days=${days}`;
          break;
        
        case 'get_weekly_stats':
          apiUrl = `${youtubeAgentUrl}/api/v1/analytics/weekly`;
          if (channel_id) apiUrl += `?channel_id=${channel_id}`;
          if (days) apiUrl += `${apiUrl.includes('?') ? '&' : '?'}days=${days}`;
          break;
        
        case 'get_monthly_stats':
          apiUrl = `${youtubeAgentUrl}/api/v1/analytics/monthly`;
          if (channel_id) apiUrl += `?channel_id=${channel_id}`;
          break;
        
        case 'get_hourly_stats':
          apiUrl = `${youtubeAgentUrl}/api/v1/analytics/hourly`;
          if (channel_id) apiUrl += `?channel_id=${channel_id}`;
          break;
        
        // Content analysis
        case 'analyze_content_performance':
          if (!topic && !topics) return { error: 'Informe topic ou topics.' };
          apiUrl = `${youtubeAgentUrl}/api/v1/analytics/content/performance`;
          method = 'POST';
          payload = { topics: topics || [topic] };
          break;
        
        case 'get_best_performing_topics':
          apiUrl = `${youtubeAgentUrl}/api/v1/analytics/content/best-topics`;
          if (channel_id) apiUrl += `?channel_id=${channel_id}`;
          if (limit) apiUrl += `${apiUrl.includes('?') ? '&' : '?'}limit=${limit}`;
          break;
        
        case 'get_worst_performing_topics':
          apiUrl = `${youtubeAgentUrl}/api/v1/analytics/content/worst-topics`;
          if (channel_id) apiUrl += `?channel_id=${channel_id}`;
          if (limit) apiUrl += `${apiUrl.includes('?') ? '&' : '?'}limit=${limit}`;
          break;
        
        case 'get_content_gaps':
          apiUrl = `${youtubeAgentUrl}/api/v1/analytics/content/gaps`;
          if (channel_id) apiUrl += `?channel_id=${channel_id}`;
          break;
        
        // Trend analysis
        case 'get_trending_topics':
          apiUrl = `${youtubeAgentUrl}/api/v1/analytics/trends/topics`;
          if (channel_id) apiUrl += `?channel_id=${channel_id}`;
          if (limit) apiUrl += `${apiUrl.includes('?') ? '&' : '?'}limit=${limit}`;
          break;
        
        case 'get_seasonal_trends':
          apiUrl = `${youtubeAgentUrl}/api/v1/analytics/trends/seasonal`;
          if (channel_id) apiUrl += `?channel_id=${channel_id}`;
          break;
        
        case 'get_competitor_analysis':
          if (!competitor_channel_id && !competitor_channel_ids) {
            return { error: 'Informe competitor_channel_id ou competitor_channel_ids.' };
          }
          apiUrl = `${youtubeAgentUrl}/api/v1/analytics/competitors`;
          method = 'POST';
          payload = {
            competitor_ids: competitor_channel_ids || [competitor_channel_id],
          };
          break;
        
        // Recommendations
        case 'get_optimization_suggestions':
          apiUrl = `${youtubeAgentUrl}/api/v1/analytics/recommendations/optimization`;
          if (channel_id) apiUrl += `?channel_id=${channel_id}`;
          if (ai_provider) apiUrl += `${apiUrl.includes('?') ? '&' : '?'}ai_provider=${ai_provider}`;
          if (ai_model) apiUrl += `${apiUrl.includes('?') ? '&' : '?'}ai_model=${ai_model}`;
          break;
        
        case 'get_content_suggestions':
          apiUrl = `${youtubeAgentUrl}/api/v1/analytics/recommendations/content`;
          if (channel_id) apiUrl += `?channel_id=${channel_id}`;
          if (limit) apiUrl += `${apiUrl.includes('?') ? '&' : '?'}limit=${limit}`;
          if (ai_provider) apiUrl += `${apiUrl.includes('?') ? '&' : '?'}ai_provider=${ai_provider}`;
          break;
        
        case 'get_publishing_suggestions':
          apiUrl = `${youtubeAgentUrl}/api/v1/analytics/recommendations/publishing`;
          if (channel_id) apiUrl += `?channel_id=${channel_id}`;
          if (ai_provider) apiUrl += `${apiUrl.includes('?') ? '&' : '?'}ai_provider=${ai_provider}`;
          break;
        
        case 'get_seo_suggestions':
          if (!video_id) return { error: 'Informe video_id.' };
          apiUrl = `${youtubeAgentUrl}/api/v1/analytics/recommendations/seo/${video_id}`;
          break;
        
        // Reports
        case 'generate_report':
          apiUrl = `${youtubeAgentUrl}/api/v1/analytics/report`;
          method = 'POST';
          payload = {
            report_type,
            format: report_format,
            channel_id,
            start_date,
            end_date,
            include_competitors,
            include_trends,
          };
          break;
        
        case 'generate_comparison_report':
          if (!video_ids || video_ids.length < 2) {
            return { error: 'Informe video_ids com pelo menos 2 videos.' };
          }
          apiUrl = `${youtubeAgentUrl}/api/v1/analytics/report/comparison`;
          method = 'POST';
          payload = {
            video_ids,
            format: report_format,
            metrics: metrics || ['views', 'likes', 'watch_time'],
          };
          break;
        
        case 'export_data':
          apiUrl = `${youtubeAgentUrl}/api/v1/analytics/export`;
          method = 'POST';
          payload = {
            format: report_format,
            channel_id,
            start_date,
            end_date,
            metric,
          };
          break;
        
        // Health check
        case 'health_check':
          apiUrl = `${youtubeAgentUrl}/health`;
          break;
        
        default:
          return { error: `Acao desconhecida: ${action}` };
      }
      
      // Fazer a requisicao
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
        timeout: DEFAULT_TIMEOUT,
      });
      
      if (!response.ok) {
        const errorText = await response.text();
        let errorMsg = `Erro na API do YouTube Analytics: ${response.status}`;
        
        try {
          const errorData = JSON.parse(errorText);
          errorMsg = errorData.message || errorData.error || errorMsg;
        } catch (e) {
          errorMsg = errorText || errorMsg;
        }
        
        return {
          error: errorMsg,
          status: response.status,
          url: youtubeAgentUrl,
        };
      }
      
      const data = await response.json();
      
      return formatYouTubeAnalyticsResponse(action, data);
      
    } catch (err) {
      return {
        error: `Nao foi possivel executar ${action} no YouTube Analytics: ${err.message}`,
        url: youtubeAgentUrl,
        action,
        instructions: '1. Verifique se o YouTube Agent esta rodando\n2. Configure YOUTUBE_AGENT_URL e YOUTUBE_AGENT_API_KEY no .env',
      };
    }
  },
};

// Formatar resposta para ser mais amigavel
function formatYouTubeAnalyticsResponse(action, data) {
  const defaultResponse = { success: true, data };
  
  // Overview metrics
  if (action.includes('overview') || action.includes('stats')) {
    return {
      ...defaultResponse,
      message: `Estatisticas obtidas com sucesso!`,
      total_views: data.total_views,
      total_videos: data.total_videos,
      total_subscribers: data.total_subscribers,
    };
  }
  
  // Video analytics
  if (action.includes('video')) {
    switch (action) {
      case 'get_video_analytics':
      case 'get_video_performance':
        return {
          ...defaultResponse,
          message: `Analise do video obtida com sucesso!`,
          video_id: data.video_id,
          views: data.views,
          likes: data.likes,
          comments: data.comments,
          watch_time: data.watch_time,
        };
      case 'get_top_videos':
        return {
          ...defaultResponse,
          message: `Top videos obtidos com sucesso!`,
          videos: data.videos || [],
          count: data.count || data.length || 0,
        };
      case 'get_recent_videos':
        return {
          ...defaultResponse,
          message: `Videos recentes obtidos com sucesso!`,
          videos: data.videos || [],
          count: data.count || data.length || 0,
        };
      case 'compare_videos':
        return {
          ...defaultResponse,
          message: `Comparacao de videos concluida!`,
          comparison: data.comparison,
        };
    }
  }
  
  // Engagement metrics
  if (action.includes('engagement')) {
    return {
      ...defaultResponse,
      message: `Metricas de engajamento obtidas!`,
      likes: data.likes,
      dislikes: data.dislikes,
      comments: data.comments,
      shares: data.shares,
      like_ratio: data.like_ratio,
    };
  }
  
  // Audience analytics
  if (action.includes('audience')) {
    switch (action) {
      case 'get_audience_demographics':
        return {
          ...defaultResponse,
          message: `Demografia da audiencia obtida!`,
          demographics: data.demographics,
        };
      case 'get_audience_retention':
        return {
          ...defaultResponse,
          message: `Retencao da audiencia obtida!`,
          retention_rate: data.retention_rate,
        };
      case 'get_audience_geography':
        return {
          ...defaultResponse,
          message: `Geografia da audiencia obtida!`,
          countries: data.countries,
        };
    }
  }
  
  // Revenue analytics
  if (action.includes('revenue') || action.includes('rpm')) {
    return {
      ...defaultResponse,
      message: `Analise de receita obtida!`,
      estimated_revenue: data.estimated_revenue,
      rpm: data.rpm,
      currency: data.currency,
    };
  }
  
  // Content analysis
  if (action.includes('content')) {
    switch (action) {
      case 'analyze_content_performance':
        return {
          ...defaultResponse,
          message: `Analise de desempenho do conteudo concluida!`,
          performance: data.performance,
        };
      case 'get_best_performing_topics':
        return {
          ...defaultResponse,
          message: `Topicos com melhor desempenho obtidos!`,
          topics: data.topics || [],
          count: data.count || data.length || 0,
        };
      case 'get_worst_performing_topics':
        return {
          ...defaultResponse,
          message: `Topicos com pior desempenho obtidos!`,
          topics: data.topics || [],
          count: data.count || data.length || 0,
        };
      case 'get_content_gaps':
        return {
          ...defaultResponse,
          message: `Lacunas de conteudo identificadas!`,
          gaps: data.gaps || [],
        };
    }
  }
  
  // Trend analysis
  if (action.includes('trend')) {
    return {
      ...defaultResponse,
      message: `Analise de tendencias concluida!`,
      trends: data.trends || [],
    };
  }
  
  // Competitor analysis
  if (action.includes('competitor')) {
    return {
      ...defaultResponse,
      message: `Analise de concorrentes concluida!`,
      competitors: data.competitors || [],
      comparison: data.comparison,
    };
  }
  
  // Recommendations
  if (action.includes('recommendations') || action.includes('suggestions')) {
    return {
      ...defaultResponse,
      message: `Sugestoes geradas com sucesso!`,
      suggestions: data.suggestions || [],
      count: data.count || data.length || 0,
    };
  }
  
  // Reports
  if (action.includes('report')) {
    return {
      ...defaultResponse,
      message: `Relatorio gerado com sucesso!`,
      report: data.report,
      format: data.format,
      download_url: data.download_url,
    };
  }
  
  // Export
  if (action === 'export_data') {
    return {
      ...defaultResponse,
      message: `Dados exportados com sucesso!`,
      download_url: data.download_url,
      file_path: data.file_path,
    };
  }
  
  // Health check
  if (action === 'health_check') {
    return {
      ...defaultResponse,
      status: data.status,
      version: data.version,
      message: 'YouTube Analytics Agent esta funcionando',
    };
  }
  
  return defaultResponse;
}
