/**
 * Tool: youtube_agent_manage
 * Gerenciamento completo de canal do YouTube com YouTube Automation Agent (AgentTube/Lumen)
 * 
 * YouTube Automation Agent é um sistema de automação completa de canal do YouTube usando IA
 * Site: https://github.com/darkzOGx/youtube-automation-agent
 * 
 * Requisitos:
 * - YouTube Automation Agent deve estar rodando (local ou remoto)
 * - Configure YOUTUBE_AGENT_URL no .env (ex: http://localhost:3456)
 * - Configure YOUTUBE_AGENT_API_KEY se usar autenticação
 * - YouTube Data API credentials configurado no AgentTube
 */

import fetch from 'node-fetch';

export default {
  name: 'youtube_agent_manage',
  description: 'Gerencia um canal do YouTube automaticamente usando o YouTube Automation Agent. Permite criar estratégias de conteúdo, gerar vídeos, agendar publicações, analisar desempenho e mais.',
  parameters: {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        description: 'Ação a ser executada',
        enum: [
          // Autonomous Operator
          'activate_operator',        // Ativa o operador autônomo
          'deactivate_operator',      // Desativa o operador autônomo
          'get_operator_status',      // Verifica status do operador
          'save_strategy',            // Salva uma estratégia de canal
          'get_strategy',             // Obtém estratégia atual
          
          // Content Generation
          'generate_video',           // Gera um vídeo (tópico específico)
          'queue_video',              // Adiciona à fila de geração
          'get_generation_status',   // Status da geração
          
          // Publishing
          'schedule_video',          // Agenda um vídeo
          'publish_video',            // Publica um vídeo imediatamente
          'get_publish_queue',        // Lista fila de publicação
          
          // Review
          'approve_content',         // Aprova um conteúdo
          'reject_content',          // Rejeita um conteúdo
          'get_review_queue',         // Lista fila de revisão
          
          // Analytics
          'get_analytics',           // Obtém analíticas do canal
          'get_video_analytics',     // Obtém analíticas de um vídeo específico
          'get_retention',            // Obtém curva de retenção
          
          // Engagement
          'get_comments',             // Obtém comentários de um vídeo
          'draft_reply',              // Cria resposta a comentário
          'post_reply',               // Publica resposta a comentário
          
          // Content Management
          'list_productions',        // Lista todas as produções
          'get_production',          // Obtém detalhes de uma produção
          'resume_production',       // Retoma uma produção interrompida
          'repair_scene',            // Repara uma cena específica
          
          // Growth Experiments
          'create_experiment',       // Cria experimento de crescimento
          'start_experiment',        // Inicia experimento
          'get_experiments',         // Lista experimentos
          
          // Health & Readiness
          'check_readiness',          // Verifica prontidão de produção
          'run_readiness_probe',     // Executa probe de prontidão
          'get_health',              // Verifica health do sistema
        ],
        required: true,
      },
      
      // Autonomous Operator parameters
      objective: {
        type: 'string',
        description: 'Objetivo do canal (ex: "Own practical AI automation for small teams")',
      },
      audience: {
        type: 'string',
        description: 'Audiência alvo (ex: "Small business operators")',
      },
      content_pillars: {
        type: 'array',
        description: 'Pilares de conteúdo',
        items: { type: 'string' },
      },
      cadence_per_week: {
        type: 'number',
        description: 'Frequência de publicação por semana',
        minimum: 1,
        maximum: 7,
      },
      videos_per_run: {
        type: 'number',
        description: 'Vídeos por execução',
        minimum: 1,
        maximum: 10,
      },
      default_format: {
        type: 'string',
        description: 'Formato padrão dos vídeos',
        enum: ['tutorial', 'list', 'review', 'story', 'news', 'podcast', 'other'],
      },
      default_length: {
        type: 'string',
        description: 'Duração padrão dos vídeos',
        enum: ['short', 'medium', 'long'],
      },
      primary_kpi: {
        type: 'string',
        description: 'KPI principal',
        enum: ['views', 'watch_hours', 'subscribers', 'engagement_rate', 'estimated_revenue'],
      },
      target_value: {
        type: 'number',
        description: 'Valor alvo do KPI',
      },
      target_window_days: {
        type: 'number',
        description: 'Janela de dias para atingir o alvo',
        default: 28,
      },
      monthly_budget: {
        type: 'number',
        description: 'Orçamento mensal em USD',
      },
      outcome_currency: {
        type: 'string',
        description: 'Moeda para cálculo de ROI',
        default: 'USD',
      },
      
      // Video generation parameters
      topic: {
        type: 'string',
        description: 'Tópico para geração de vídeo',
      },
      style: {
        type: 'string',
        description: 'Estilo do vídeo',
        enum: ['tutorial', 'list', 'review', 'story', 'news', 'podcast', 'other'],
      },
      length: {
        type: 'string',
        description: 'Duração do vídeo',
        enum: ['short', 'medium', 'long'],
      },
      
      // Publishing parameters
      video_id: {
        type: 'string',
        description: 'ID do vídeo ou produção',
      },
      production_id: {
        type: 'string',
        description: 'ID da produção',
      },
      content_id: {
        type: 'string',
        description: 'ID do conteúdo',
      },
      privacy_status: {
        type: 'string',
        description: 'Status de privacidade',
        enum: ['public', 'private', 'unlisted'],
      },
      scheduled_time: {
        type: 'string',
        description: 'Horário para agendamento (ISO date)',
      },
      
      // Review parameters
      fact_checked: {
        type: 'boolean',
        description: 'Verificação de fatos concluída',
        default: false,
      },
      rights_confirmed: {
        type: 'boolean',
        description: 'Direitos confirmados',
        default: false,
      },
      
      // Analytics parameters
      time_window: {
        type: 'string',
        description: 'Janela de tempo para analíticas',
        enum: ['24h', '7d', '30d', '90d', 'all'],
        default: '7d',
      },
      
      // Engagement parameters
      comment_text: {
        type: 'string',
        description: 'Texto do comentário para responder',
      },
      reply_text: {
        type: 'string',
        description: 'Texto da resposta',
      },
      
      // Experiment parameters
      arm_duration_hours: {
        type: 'number',
        description: 'Duração de cada arm em horas',
        default: 48,
      },
      min_impressions: {
        type: 'number',
        description: 'Impressões mínimas por arm',
        default: 1000,
      },
    },
    required: ['action'],
  },

  async execute(params) {
    const { action } = params;
    const youtubeAgentUrl = process.env.YOUTUBE_AGENT_URL || 'http://localhost:3456';
    const apiKey = process.env.YOUTUBE_AGENT_API_KEY;

    const headers = {
      'Content-Type': 'application/json',
      'User-Agent': 'SamuelAI/1.0',
    };

    if (apiKey) {
      headers['x-api-key'] = apiKey;
    }

    try {
      let apiUrl = '';
      let method = 'GET';
      let payload = {};

      // Extrai parâmetros específicos
      const {
        objective, audience, content_pillars, cadence_per_week, videos_per_run,
        default_format, default_length, primary_kpi, target_value, target_window_days,
        monthly_budget, outcome_currency,
        topic, style, length,
        video_id, production_id, content_id, privacy_status, scheduled_time,
        fact_checked, rights_confirmed,
        time_window,
        comment_text, reply_text,
        arm_duration_hours, min_impressions,
      } = params;

      switch (action) {
        // ==================== AUTONOMOUS OPERATOR ====================
        
        case 'activate_operator':
          apiUrl = `${youtubeAgentUrl}/api/operator/start`;
          method = 'POST';
          break;

        case 'deactivate_operator':
          apiUrl = `${youtubeAgentUrl}/api/operator/stop`;
          method = 'POST';
          break;

        case 'get_operator_status':
          apiUrl = `${youtubeAgentUrl}/api/operator/status`;
          break;

        case 'save_strategy':
          apiUrl = `${youtubeAgentUrl}/api/operator/strategy`;
          method = 'PUT';
          payload = {
            objective,
            audience,
            contentPillars: content_pillars,
            cadencePerWeek: cadence_per_week,
            videosPerRun: videos_per_run,
            defaultFormat: default_format,
            defaultLength: default_length,
            primaryKpi: primary_kpi,
            targetValue: target_value,
            targetWindowDays: target_window_days,
            monthlyBudget: monthly_budget,
            outcomeCurrency: outcome_currency,
            status: 'draft',
          };
          break;

        case 'get_strategy':
          apiUrl = `${youtubeAgentUrl}/api/operator/strategy`;
          break;

        // ==================== CONTENT GENERATION ====================
        
        case 'generate_video':
          apiUrl = `${youtubeAgentUrl}/generate`;
          method = 'POST';
          payload = {
            topic,
            style,
            length,
          };
          break;

        case 'queue_video':
          apiUrl = `${youtubeAgentUrl}/api/jobs`;
          method = 'POST';
          payload = {
            topic,
            style,
            length,
          };
          break;

        case 'get_generation_status':
          if (!production_id && !video_id) {
            return { error: 'Informe production_id ou video_id' };
          }
          apiUrl = `${youtubeAgentUrl}/api/jobs/${production_id || video_id}`;
          break;

        // ==================== PUBLISHING ====================
        
        case 'schedule_video':
          if (!content_id) return { error: 'Informe content_id' };
          apiUrl = `${youtubeAgentUrl}/api/content/${content_id}/schedule`;
          method = 'POST';
          payload = {
            privacyStatus: privacy_status,
            scheduledTime: scheduled_time,
          };
          break;

        case 'publish_video':
          if (!content_id) return { error: 'Informe content_id' };
          apiUrl = `${youtubeAgentUrl}/api/content/${content_id}/publish`;
          method = 'POST';
          payload = {
            privacyStatus: privacy_status || 'public',
          };
          break;

        case 'get_publish_queue':
          apiUrl = `${youtubeAgentUrl}/schedule`;
          break;

        // ==================== REVIEW ====================
        
        case 'approve_content':
          if (!content_id) return { error: 'Informe content_id' };
          apiUrl = `${youtubeAgentUrl}/api/content/${content_id}/approve`;
          method = 'POST';
          payload = {
            privacyStatus: privacy_status || 'private',
            factChecked: fact_checked || false,
            rightsConfirmed: rights_confirmed || false,
          };
          break;

        case 'reject_content':
          if (!content_id) return { error: 'Informe content_id' };
          apiUrl = `${youtubeAgentUrl}/api/content/${content_id}/reject`;
          method = 'POST';
          break;

        case 'get_review_queue':
          apiUrl = `${youtubeAgentUrl}/api/content?status=pending`;
          break;

        // ==================== ANALYTICS ====================
        
        case 'get_analytics':
          apiUrl = `${youtubeAgentUrl}/analytics?window=${time_window || '7d'}`;
          break;

        case 'get_video_analytics':
          if (!video_id) return { error: 'Informe video_id' };
          apiUrl = `${youtubeAgentUrl}/api/analytics/${video_id}?window=${time_window || '7d'}`;
          break;

        case 'get_retention':
          if (!video_id) return { error: 'Informe video_id' };
          apiUrl = `${youtubeAgentUrl}/api/retention/${video_id}`;
          break;

        // ==================== ENGAGEMENT ====================
        
        case 'get_comments':
          if (!video_id) return { error: 'Informe video_id' };
          apiUrl = `${youtubeAgentUrl}/api/engagement/${video_id}/comments`;
          break;

        case 'draft_reply':
          if (!video_id || !comment_text) return { error: 'Informe video_id e comment_text' };
          apiUrl = `${youtubeAgentUrl}/api/engagement/${video_id}/draft-reply`;
          method = 'POST';
          payload = {
            commentText: comment_text,
            replyText: reply_text,
          };
          break;

        case 'post_reply':
          if (!video_id || !comment_text) return { error: 'Informe video_id e comment_text' };
          apiUrl = `${youtubeAgentUrl}/api/engagement/${video_id}/post-reply`;
          method = 'POST';
          payload = {
            commentText: comment_text,
            replyText: reply_text,
          };
          break;

        // ==================== CONTENT MANAGEMENT ====================
        
        case 'list_productions':
          apiUrl = `${youtubeAgentUrl}/api/productions`;
          break;

        case 'get_production':
          if (!production_id) return { error: 'Informe production_id' };
          apiUrl = `${youtubeAgentUrl}/api/productions/${production_id}`;
          break;

        case 'resume_production':
          if (!production_id) return { error: 'Informe production_id' };
          apiUrl = `${youtubeAgentUrl}/api/jobs/${production_id}/resume`;
          method = 'POST';
          break;

        case 'repair_scene':
          if (!production_id) return { error: 'Informe production_id' };
          apiUrl = `${youtubeAgentUrl}/api/productions/${production_id}/repair-scene`;
          method = 'POST';
          payload = { stage: 'scene' }; // Pode ser personalizado
          break;

        // ==================== GROWTH EXPERIMENTS ====================
        
        case 'create_experiment':
          if (!production_id) return { error: 'Informe production_id' };
          apiUrl = `${youtubeAgentUrl}/api/experiments`;
          method = 'POST';
          payload = {
            productionId: production_id,
            armDurationHours: arm_duration_hours || 48,
            minImpressions: min_impressions || 1000,
          };
          break;

        case 'start_experiment':
          if (!production_id) return { error: 'Informe experiment_id ou production_id' };
          const experimentId = production_id; // Ou usar parâmetro separado
          apiUrl = `${youtubeAgentUrl}/api/experiments/${experimentId}/approve`;
          method = 'POST';
          payload = { confirmed: true };
          break;

        case 'get_experiments':
          apiUrl = `${youtubeAgentUrl}/api/experiments`;
          break;

        // ==================== HEALTH & READINESS ====================
        
        case 'check_readiness':
          apiUrl = `${youtubeAgentUrl}/api/readiness`;
          break;

        case 'run_readiness_probe':
          apiUrl = `${youtubeAgentUrl}/api/readiness/run`;
          method = 'POST';
          payload = { includePaidMedia: false };
          break;

        case 'get_health':
          apiUrl = `${youtubeAgentUrl}/health`;
          break;

        default:
          return { error: `Ação desconhecida: ${action}` };
      }

      const response = await fetch(apiUrl, {
        method,
        headers,
        body: method !== 'GET' ? JSON.stringify(payload) : null,
      });

      if (!response.ok) {
        const errorText = await response.text();
        let errorMsg = `Erro na API do YouTube Agent: ${response.status}`;
        
        try {
          const errorData = JSON.parse(errorText);
          errorMsg = errorData.message || errorData.error || errorMsg;
        } catch (e) {
          errorMsg = errorText || errorMsg;
        }

        return {
          error: errorMsg,
          status: response.status,
          action,
        };
      }

      const data = await response.json();

      // Formatar resposta com base na ação
      return formatYouTubeAgentResponse(action, data);

    } catch (err) {
      return {
        error: `Não foi possível executar ação no YouTube Automation Agent: ${err.message}`,
        action,
        url: process.env.YOUTUBE_AGENT_URL,
        instructions: `1. Inicie o YouTube Automation Agent: npm start
2. Configure no .env: YOUTUBE_AGENT_URL=http://localhost:3456
3. Configure as credenciais do YouTube Data API no AgentTube
4. Opcional: YOUTUBE_AGENT_API_KEY=sua_chave`,
      };
    }
  },
};

/**
 * Formata a resposta com base na ação
 */
function formatYouTubeAgentResponse(action, data) {
  const defaultResponse = { success: true, data };

  switch (action) {
    // Autonomous Operator
    case 'activate_operator':
      return {
        ...defaultResponse,
        message: 'Operador autônomo ativado com sucesso!',
        operator_status: data.status,
        run_id: data.runId,
      };

    case 'deactivate_operator':
      return {
        ...defaultResponse,
        message: 'Operador autônomo desativado.',
      };

    case 'get_operator_status':
      return {
        ...defaultResponse,
        active: data.active,
        current_run: data.currentRun,
        strategy: data.strategy,
      };

    case 'save_strategy':
      return {
        ...defaultResponse,
        message: 'Estratégia salva com sucesso!',
        strategy_id: data.id,
      };

    case 'get_strategy':
      return {
        ...defaultResponse,
        strategy: data,
      };

    // Content Generation
    case 'generate_video':
    case 'queue_video':
      return {
        ...defaultResponse,
        message: 'Vídeo adicionado à fila de geração!',
        job_id: data.jobId,
        production_id: data.productionId,
        status: data.status,
      };

    case 'get_generation_status':
      return {
        ...defaultResponse,
        job_id: data.id,
        status: data.status,
        progress: data.progress,
        current_stage: data.currentStage,
        error: data.error,
      };

    // Publishing
    case 'schedule_video':
      return {
        ...defaultResponse,
        message: 'Vídeo agendado com sucesso!',
        scheduled_time: data.scheduledTime,
        video_id: data.videoId,
      };

    case 'publish_video':
      return {
        ...defaultResponse,
        message: 'Vídeo publicado com sucesso!',
        video_id: data.videoId,
        url: data.url,
      };

    case 'get_publish_queue':
      return {
        ...defaultResponse,
        queue: data.queue || data,
        count: data.count || data.length || 0,
      };

    // Review
    case 'approve_content':
      return {
        ...defaultResponse,
        message: 'Conteúdo aprovado e agendado para publicação!',
        content_id: data.contentId,
        publish_time: data.publishTime,
      };

    case 'reject_content':
      return {
        ...defaultResponse,
        message: 'Conteúdo rejeitado.',
        content_id: data.contentId,
      };

    case 'get_review_queue':
      return {
        ...defaultResponse,
        queue: data.queue || data,
        count: data.count || data.length || 0,
      };

    // Analytics
    case 'get_analytics':
      return {
        ...defaultResponse,
        summary: data.summary,
        videos: data.videos,
        performance: data.performance,
        recommendations: data.recommendations,
      };

    case 'get_video_analytics':
      return {
        ...defaultResponse,
        video_id: data.videoId,
        metrics: data.metrics,
        engagement: data.engagement,
        retention: data.retention,
      };

    case 'get_retention':
      return {
        ...defaultResponse,
        video_id: data.videoId,
        retention_curve: data.retentionCurve,
        scene_analysis: data.sceneAnalysis,
      };

    // Engagement
    case 'get_comments':
      return {
        ...defaultResponse,
        video_id: data.videoId,
        comments: data.comments || [],
        themes: data.themes || [],
        sentiment: data.sentiment,
      };

    case 'draft_reply':
      return {
        ...defaultResponse,
        message: 'Resposta criada com sucesso!',
        reply_id: data.replyId,
        reply_text: data.replyText,
      };

    case 'post_reply':
      return {
        ...defaultResponse,
        message: 'Resposta publicada com sucesso!',
        reply_id: data.replyId,
        comment_id: data.commentId,
      };

    // Content Management
    case 'list_productions':
      return {
        ...defaultResponse,
        productions: data.productions || data,
        count: data.count || data.length || 0,
      };

    case 'get_production':
      return {
        ...defaultResponse,
        production: data,
      };

    case 'resume_production':
      return {
        ...defaultResponse,
        message: 'Produção retomada com sucesso!',
        job_id: data.jobId,
        status: data.status,
      };

    case 'repair_scene':
      return {
        ...defaultResponse,
        message: 'Cena reparada com sucesso!',
        scene_id: data.sceneId,
      };

    // Growth Experiments
    case 'create_experiment':
      return {
        ...defaultResponse,
        message: 'Experimento criado com sucesso!',
        experiment_id: data.experimentId,
      };

    case 'start_experiment':
      return {
        ...defaultResponse,
        message: 'Experimento iniciado!',
        experiment_id: data.experimentId,
      };

    case 'get_experiments':
      return {
        ...defaultResponse,
        experiments: data.experiments || data,
        count: data.count || data.length || 0,
      };

    // Health & Readiness
    case 'check_readiness':
      return {
        ...defaultResponse,
        ready: data.ready,
        checks: data.checks,
        blocking_issues: data.blockingIssues || [],
      };

    case 'run_readiness_probe':
      return {
        ...defaultResponse,
        message: 'Probe de prontidão executado!',
        results: data.results,
      };

    case 'get_health':
      return {
        ...defaultResponse,
        status: data.status,
        version: data.version,
        uptime: data.uptime,
      };

    default:
      return defaultResponse;
  }
}
