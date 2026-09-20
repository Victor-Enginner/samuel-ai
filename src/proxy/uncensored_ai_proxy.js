/**
 * Uncensored AI Proxy Server
 * 
 * Proxy local para interagir com https://uncensored.com/ai
 * usando autenticacao JWT. Permite que o Samuel AI acesse os modelos
 * sem censura atraves de uma interface local segura.
 * 
 * Uso:
 * 1. Configure UNCENSORED_PROXY_TOKEN no .env (seu JWT token)
 * 2. Execute: node src/proxy/uncensored_ai_proxy.js
 * 3. O proxy ficara disponivel em http://localhost:3000
 * 4. Configure no Samuel AI: UNCENSORED_PROXY_URL=http://localhost:3000
 * 
 * Autenticacao:
 * O proxy validara o token JWT automaticamente e mantera a sessao ativa.
 * 
 * Rotas disponiveis:
 * - GET  /health                    - Verificar status do proxy
 * - GET  /api/v1/models            - Listar modelos disponiveis
 * - GET  /api/v1/models/:model     - Obter info de um modelo
 * - POST /api/v1/chat              - Chat com o modelo
 * - POST /api/v1/complete          - Completar prompt
 * - POST /api/v1/stream            - Stream de resposta
 */

import express from 'express';
import cors from 'cors';
import fetch from 'node-fetch';
import dotenv from 'dotenv';

// Carregar variaveis de ambiente
dotenv.config();

const app = express();
const PORT = process.env.UNCENSORED_PROXY_PORT || 3000;

// Middleware
app.use(cors({
  origin: '*', // Permitir todas as origens para desenvolvimento
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'],
  allowedHeaders: ['Content-Type', 'Authorization', 'User-Agent'],
}));
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Token de autenticacao do usuario
const USER_TOKEN = process.env.UNCENSORED_PROXY_TOKEN || process.env.UNCENSORED_API_TOKEN;

// URL base da API do Uncensored
const UNCENSORED_BASE_URL = 'https://uncensored.com/ai';

// Valida o token JWT basico (verifica se existe e nao esta expirado)
function validateToken(req, res, next) {
  // Para Health check, nao precisa de token
  if (req.path === '/health' || req.path === '/') {
    return next();
  }
  
  // Verificar se tem token no header ou query
  let token = req.headers.authorization?.replace('Bearer ', '') || 
              req.query.token ||
              USER_TOKEN;
  
  if (!token) {
    return res.status(401).json({
      error: 'Token de autenticacao nao fornecido',
      instructions: 'Configure UNCENSORED_PROXY_TOKEN no .env ou envie no header Authorization: Bearer <token>',
    });
  }
  
  // Verificar se o token e valido (basico - apenas verifica se nao esta vazio)
  if (token === 'undefined' || token === 'null' || token.length < 10) {
    return res.status(401).json({
      error: 'Token invalido',
      instructions: 'Verifique se o token JWT e valido',
    });
  }
  
  // Para o token do usuario fornecido, verificar se esta expirado
  try {
    const payload = parseJwtPayload(token);
    if (payload && payload.exp) {
      const now = Math.floor(Date.now() / 1000);
      if (payload.exp < now) {
        return res.status(401).json({
          error: 'Token expirado',
          expired_at: new Date(payload.exp * 1000).toISOString(),
          instructions: 'Obtenha um novo token em https://uncensored.com/ai',
        });
      }
    }
  } catch (err) {
    // Se nao conseguir decodificar, continuar (pode ser um token valido mas sem formato JWT padrao)
    console.log('[Proxy] Nao foi possivel decodificar token:', err.message);
  }
  
  // Adicionar token ao request para ser usado nas chamadas a API
  req.uncensoredToken = token;
  next();
}

// Parsing basico do JWT payload (sem verificacao de assinatura)
function parseJwtPayload(token) {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    
    const payloadBase64 = parts[1];
    const payloadJson = Buffer.from(payloadBase64, 'base64').toString('utf-8');
    return JSON.parse(payloadJson);
  } catch (err) {
    return null;
  }
}

// App informação
app.get('/', (req, res) => {
  res.json({
    name: 'Uncensored AI Proxy',
    version: '1.0.0',
    description: 'Proxy local para Uncensored.com AI',
    status: 'running',
    endpoints: [
      '/health',
      '/api/v1/models',
      '/api/v1/models/:model',
      '/api/v1/chat',
      '/api/v1/complete',
      '/api/v1/stream',
    ],
    documentation: 'Veja o arquivo uncensored_ai_proxy.js para mais informacoes',
  });
});

// Health check
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    version: '1.0.0',
    service: 'Uncensored AI Proxy',
    token_configured: !!USER_TOKEN,
  });
});

// Middleware de autenticacao para todas as rotas da API
app.use('/api', validateToken);

// ========== ROTAS DA API ==========

// Listar modelos disponiveis
app.get('/api/v1/models', async (req, res) => {
  try {
    const response = await fetch(`${UNCENSORED_BASE_URL}/api/v1/models`, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${req.uncensoredToken}`,
        'Content-Type': 'application/json',
        'User-Agent': 'SamuelAI-Proxy/1.0',
      },
    });
    
    const data = await handleApiResponse(response, res);
    
    // Filtrar modelos se necessario
    const { include_system, include_custom } = req.query;
    let models = data.models || data;
    
    if (!include_system) {
      models = models.filter(m => m.type !== 'system');
    }
    if (!include_custom) {
      models = models.filter(m => m.type !== 'custom');
    }
    
    res.json({
      success: true,
      models,
      count: models.length,
      cached: false,
    });
  } catch (err) {
    handleError(res, err, 'list_models');
  }
});

// Obter informacoes de um modelo especifico
app.get('/api/v1/models/:model', async (req, res) => {
  try {
    const { model } = req.params;
    
    const response = await fetch(`${UNCENSORED_BASE_URL}/api/v1/models/${model}`, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${req.uncensoredToken}`,
        'Content-Type': 'application/json',
        'User-Agent': 'SamuelAI-Proxy/1.0',
      },
    });
    
    const data = await handleApiResponse(response, res);
    res.json(data);
  } catch (err) {
    handleError(res, err, 'get_model_info');
  }
});

// Chat com o modelo
app.post('/api/v1/chat', async (req, res) => {
  try {
    const { messages, model, temperature, max_tokens, top_p, stream } = req.body;
    
    if (!messages || !Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ error: 'Informe messages (array de objetos com role e content)' });
    }
    
    const payload = {
      messages,
      model: model || undefined,
      temperature: temperature || 0.7,
      max_tokens: max_tokens || 2048,
      top_p: top_p || 0.9,
      stream: stream || false,
    };
    
    const response = await fetch(`${UNCENSORED_BASE_URL}/api/v1/chat`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${req.uncensoredToken}`,
        'Content-Type': 'application/json',
        'User-Agent': 'SamuelAI-Proxy/1.0',
      },
      body: JSON.stringify(payload),
    });
    
    if (stream) {
      // Stream da resposta
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        
        const chunk = decoder.decode(value, { stream: true });
        res.write(`data: ${chunk}\n\n`);
      }
      
      res.end();
    } else {
      const data = await handleApiResponse(response, res);
      
      // Formatar resposta para ser compativel com o Samuel AI
      const formatted = formatChatResponse(data);
      res.json(formatted);
    }
  } catch (err) {
    handleError(res, err, 'chat');
  }
});

// Completar prompt
app.post('/api/v1/complete', async (req, res) => {
  try {
    const { prompt, model, temperature, max_tokens, top_p } = req.body;
    
    if (!prompt) {
      return res.status(400).json({ error: 'Informe prompt' });
    }
    
    const payload = {
      prompt,
      model: model || undefined,
      temperature: temperature || 0.7,
      max_tokens: max_tokens || 2048,
      top_p: top_p || 0.9,
    };
    
    const response = await fetch(`${UNCENSORED_BASE_URL}/api/v1/complete`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${req.uncensoredToken}`,
        'Content-Type': 'application/json',
        'User-Agent': 'SamuelAI-Proxy/1.0',
      },
      body: JSON.stringify(payload),
    });
    
    const data = await handleApiResponse(response, res);
    
    // Formatar resposta
    const formatted = formatCompleteResponse(data);
    res.json(formatted);
  } catch (err) {
    handleError(res, err, 'complete');
  }
});

// Stream de resposta
app.post('/api/v1/stream', async (req, res) => {
  try {
    const { prompt, model, temperature, max_tokens, top_p, callback_url } = req.body;
    
    if (!prompt) {
      return res.status(400).json({ error: 'Informe prompt' });
    }
    
    const payload = {
      prompt,
      model: model || undefined,
      temperature: temperature || 0.7,
      max_tokens: max_tokens || 2048,
      top_p: top_p || 0.9,
      callback_url,
    };
    
    const response = await fetch(`${UNCENSORED_BASE_URL}/api/v1/stream`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${req.uncensoredToken}`,
        'Content-Type': 'application/json',
        'User-Agent': 'SamuelAI-Proxy/1.0',
      },
      body: JSON.stringify(payload),
    });
    
    const data = await handleApiResponse(response, res);
    res.json(data);
  } catch (err) {
    handleError(res, err, 'stream');
  }
});

// ========== FUNCOES AUXILIARES ==========

async function handleApiResponse(response, res) {
  if (!response.ok) {
    const errorText = await response.text();
    let errorMsg = `Erro na API do Uncensored: ${response.status}`;
    
    try {
      const errorData = JSON.parse(errorText);
      errorMsg = errorData.message || errorData.error || errorMsg;
    } catch (e) {
      errorMsg = errorText || errorMsg;
    }
    
    res.status(response.status).json({
      error: errorMsg,
      status: response.status,
      timestamp: new Date().toISOString(),
    });
    
    // Lancar erro para interrupted o fluxo
    throw new Error(errorMsg);
  }
  
  return response.json();
}

function formatChatResponse(data) {
  // Compatibilidade com o formato esperado pelo Samuel AI
  if (data.choices && data.choices[0]) {
    return {
      success: true,
      choices: data.choices,
      message: data.choices[0].message?.content || '',
      response: data.choices[0].message?.content || '',
      usage: data.usage,
      model: data.model,
    };
  }
  
  // Formato alternativo
  if (data.message) {
    return {
      success: true,
      message: data.message,
      response: data.message,
      usage: data.usage,
      model: data.model,
    };
  }
  
  return data;
}

function formatCompleteResponse(data) {
  if (data.choices && data.choices[0]) {
    return {
      success: true,
      choices: data.choices,
      completion: data.choices[0].text || '',
      usage: data.usage,
      model: data.model,
    };
  }
  
  if (data.completion) {
    return {
      success: true,
      completion: data.completion,
      usage: data.usage,
      model: data.model,
    };
  }
  
  return data;
}

function handleError(res, err, action) {
  console.error(`[Uncensored Proxy] Erro na acao ${action}:`, err);
  
  const status = err.message?.includes('401') ? 401 : 
                 err.message?.includes('404') ? 404 : 
                 500;
  
  res.status(status).json({
    error: `Erro ao executar ${action}: ${err.message || String(err)}`,
    timestamp: new Date().toISOString(),
    instructions: 'Verifique o token e a conexao com a internet',
  });
}

// ========== INICIAR SERVIDOR ==========

app.listen(PORT, () => {
  console.log('╔═══════════════════════════════════════════════════════════════╗');
  console.log('║         Uncensored AI Proxy Server                           ║');
  console.log('╠══════════════════════════════════════════════════════════════╣');
  console.log(`║  Status:    RUNNING                                           ║`);
  console.log(`║  Port:      ${PORT}                                                 ║`);
  console.log(`║  Base URL:  http://localhost:${PORT}                            ║`);
  console.log(`║  Target:    https://uncensored.com/ai                           ║`);
  console.log(`║  Token:     ${USER_TOKEN ? 'Configured' : 'NOT CONFIGURED'}                     ║`);
  console.log('╠══════════════════════════════════════════════════════════════╣');
  console.log('║  Endpoints:                                                  ║');
  console.log('║  - GET  /health                    Health check               ║');
  console.log('║  - GET  /api/v1/models            List models                ║');
  console.log('║  - GET  /api/v1/models/:model     Model info                 ║');
  console.log('║  - POST /api/v1/chat              Chat completion            ║');
  console.log('║  - POST /api/v1/complete          Text completion            ║');
  console.log('║  - POST /api/v1/stream            Stream response            ║');
  console.log('╚══════════════════════════════════════════════════════════════╝');
  
  if (!USER_TOKEN) {
    console.log('\n⚠️  AVISO: Nao foi possivel carregar UNCENSORED_PROXY_TOKEN do .env');
    console.log('   Configure o token no .env: UNCENSORED_PROXY_TOKEN=seu_jwt_token\n');
  }
});

// Handle graceful shutdown
process.on('SIGINT', () => {
  console.log('\n\n[Uncensored Proxy] Desligando...');
  process.exit(0);
});

process.on('SIGTERM', () => {
  console.log('\n\n[Uncensored Proxy] Desligando...');
  process.exit(0);
});

export default app;
