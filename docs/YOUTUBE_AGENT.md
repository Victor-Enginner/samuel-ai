# 🎬 YouTube Automation Agent - Integração com Samuel AI

## 📌 O que é?

**YouTube Automation Agent** (também conhecido como **AgentTube** ou **Lumen**) é um **sistema de automação completa de canal do YouTube** que usa **agentes de IA** para:

- 🎯 **Pesquisar e planejar** - Analisar tendências, identificar tópicos e criar estratégias de conteúdo
- ✍️ **Escrever scripts** - Gerar roteiros com hooks, narrativa e CTAs
- 🎨 **Criar thumbnails** - Design de miniaturas com variações A/B
- 📈 **Otimizar SEO** - Palavras-chave, títulos, descrições e tags
- 🎥 **Produzir vídeos** - Coordenar áudio TTS, imagens e montagem
- ✅ **Revisar e aprovar** - Gates de qualidade, direitos e revisão humana
- 📤 **Publicar e agendar** - Uploads e agendamento de vídeos
- 📊 **Analisar desempenho** - Métricas, insights e otimização contínua
- 💬 **Engajar com audiência** - Sincronizar e responder comentários
- 🧪 **Testar variações** - Experimentos controlados de title/thumbnail
- 🎯 **Alinhar com resultados** - ROI, KPIs e aprendizado contínuo

**Site:** https://github.com/darkzOGx/youtube-automation-agent

---

## 🚀 Características Principais

### 🤖 **Operador Autônomo**
Descreva o objetivo do seu canal e o sistema cria automaticamente:
- Pesquisas de tópicos
- Planejamento de conteúdo
- Geração de scripts
- Produção de vídeos
- Otimização e publicação

### ✅ **Workflow de Aprovação**
- **Nada é publicado sem revisão humana** por padrão
- Gates de qualidade, direitos e revisão de fatos
- Controle total sobre o que é publicado

### 📊 **Análise Avançada**
- Curva de retenção por cena
- Desempenho por formato e pilar de conteúdo
- Recomendações baseadas em dados reais
- Experimentos controlados A/B

### 🔒 **Segurança e Controle**
- **Approval-first**: Publicação requer aprovação explícita
- **Fail-closed**: Se algo der errado, o sistema não publica
- **Rastreamento**: Todas as ações são registradas no SQLite

---

## 🔧 Instalação

### **Via Script de Instalação**

Execute o script de instalação do Samuel AI:

```bash
scripts\install_external_services.bat
```

Seleione a opção **10. Instalar YouTube Automation Agent**

### **Instalação Manual**

```bash
# 1. Clone o repositório
cd /c/Users/Victor\ Ads/Desktop/jarvis\ samuel/samuel-ai
git clone https://github.com/darkzOGx/youtube-automation-agent.git external/youtube-automation-agent

# 2. Navegue até a pasta
cd external/youtube-automation-agent

# 3. Instale dependências
npm install

# 4. Crie arquivo .env
cat > .env << EOF
NODE_ENV=production
PORT=3456
CHANNEL_NAME=Meu Canal
TARGET_AUDIENCE=Minha Audiência
YOUTUBE_REGION=US
DEFAULT_PRIVACY_STATUS=private
MAX_CONCURRENT_JOBS=1
GENERATION_STAGE_MAX_ATTEMPTS=2
GENERATION_RETRY_BASE_MS=1000
EOF

# 5. Configure as credenciais (veja abaixo)
```

---

## ⚙ Configuração

### **1. Credenciais do YouTube Data API**

**OBRIGATÓRIO** - O YouTube Automation Agent precisa das credenciais da API.

#### Passo a passo:

1. **Acesse o Google Cloud Console:**
   - https://console.cloud.google.com/

2. **Crie um novo projeto:**
   - Clique em "Criar Projeto"
   - Dê um nome ao projeto

3. **Ative a API:**
   - Navegue até "APIs e Serviços" > "Biblioteca"
   - Procure por **"YouTube Data API v3"**
   - Clique em "Ativar"

4. **Crie credenciais OAuth 2.0:**
   - Navegue até "APIs e Serviços" > "Credenciais"
   - Clique em "Criar Credenciais" > "ID do cliente OAuth"
   - Tipo de aplicação: **"Aplicativo de área de trabalho"**
   - Nome: "YouTube Automation Agent"
   - URIs de redirecionamento: `http://localhost:3456/auth/youtube/callback`

5. **Salve as credenciais:**
   - Baixe o arquivo JSON
   - Salve como `external/youtube-automation-agent/config/credentials.json`

#### Arquivo credentials.json:
```json
{
  "installed": {
    "client_id": "SEU_CLIENT_ID",
    "client_secret": "SEU_CLIENT_SECRET",
    "redirect_uris": ["http://localhost:3456/auth/youtube/callback"]
  }
}
```

### **2. Provedor de IA**

Escolha e configure um provedor de IA no arquivo `.env`:

**OpenAI:**
```bash
OPENAI_API_KEY=sua_chave_openai
```

**Google Gemini (recomendado - grátis):**
```bash
GEMINI_API_KEY=sua_chave_gemini
```

**OpenRouter (400+ modelos):**
```bash
OPENROUTER_API_KEY=sua_chave_openrouter
```

**Outros provedores:**
- Kimi (Moonshot AI): `MOONSHOT_API_KEY=...`
- MiMo (Xiaomi): `MIMO_API_KEY=...`
- GLM (Zhipu AI): `GLM_API_KEY=...`

### **3. Configuração do Canal**

No arquivo `.env`:
```bash
# Application
CHANNEL_NAME=Meu Canal do YouTube
TARGET_AUDIENCE=Público alvo do canal
YOUTUBE_REGION=US  # ou BR para Brasil
DEFAULT_PRIVACY_STATUS=private  # private, public ou unlisted

# Performance
MAX_CONCURRENT_JOBS=1
GENERATION_STAGE_MAX_ATTEMPTS=2
GENERATION_RETRY_BASE_MS=1000
```

---

## 📄 Configuração no Samuel AI

Adicione ao arquivo `.env` do Samuel AI:

```bash
# YouTube Automation Agent (AgentTube/Lumen)
YOUTUBE_AGENT_URL=http://localhost:3456
YOUTUBE_AGENT_API_KEY=
YOUTUBE_AGENT_PORT=3456
YOUTUBE_AGENT_PATH=external/youtube-automation-agent
```

### Variáveis explicadas:

| Variável | Descrição | Valor padrão |
|----------|-----------|--------------|
| `YOUTUBE_AGENT_URL` | URL do YouTube Automation Agent | http://localhost:3456 |
| `YOUTUBE_AGENT_API_KEY` | Chave API opcional | - |
| `YOUTUBE_AGENT_PORT` | Porta do serviço | 3456 |
| `YOUTUBE_AGENT_PATH` | Caminho da instalação | external/youtube-automation-agent |

---

## 💡 Tools Disponíveis no Samuel AI

### **1. `youtube_agent_install`** - Instalação e Configuração

**Descrição:** Instala, configura e inicia o YouTube Automation Agent.

**Ações disponíveis:**
- `install` - Instala o AgentTube
- `configure` - Configura credenciais e settings
- `setup_youtube` - Configura credenciais do YouTube Data API
- `setup_ai_provider` - Configura provedor de IA
- `start` - Inicia o serviço
- `stop` - Para o serviço
- `check_status` - Verifica se está rodando
- `verify_setup` - Verifica se tudo está configurado
- `run_walkthrough` - Executa o walkthrough interativo
- `run_readiness_check` - Executa verificação de prontidão

**Exemplo de uso:**
```javascript
// Instalar o AgentTube
{ tool: "youtube_agent_install", args: { action: "install" } }

// Configurar credenciais do YouTube
{ tool: "youtube_agent_install", args: { 
  action: "setup_youtube",
  youtube_client_id: "SEU_CLIENT_ID",
  youtube_client_secret: "SEU_CLIENT_SECRET"
} }

// Configurar provedor de IA
{ tool: "youtube_agent_install", args: { 
  action: "setup_ai_provider",
  ai_provider: "gemini",
  ai_api_key: "SUA_CHAVE_GEMINI"
} }

// Iniciar o serviço
{ tool: "youtube_agent_install", args: { action: "start" } }

// Verificar status
{ tool: "youtube_agent_install", args: { action: "check_status" } }
```

### **2. `youtube_agent_manage`** - Gerenciamento do Canal

**Descrição:** Gerencia um canal do YouTube completamente usando o AgentTube.

**Ações disponíveis:**

#### **Autonomous Operator:**
- `activate_operator` - Ativa o operador autônomo
- `deactivate_operator` - Desativa o operador autônomo
- `get_operator_status` - Verifica status do operador
- `save_strategy` - Salva uma estratégia de canal
- `get_strategy` - Obtém estratégia atual

#### **Content Generation:**
- `generate_video` - Gera um vídeo
- `queue_video` - Adiciona à fila de geração
- `get_generation_status` - Status da geração

#### **Publishing:**
- `schedule_video` - Agenda um vídeo
- `publish_video` - Publica um vídeo imediatamente
- `get_publish_queue` - Lista fila de publicação

#### **Review:**
- `approve_content` - Aprova um conteúdo
- `reject_content` - Rejeita um conteúdo
- `get_review_queue` - Lista fila de revisão

#### **Analytics:**
- `get_analytics` - Obtém analíticas do canal
- `get_video_analytics` - Obtém analíticas de um vídeo
- `get_retention` - Obtém curva de retenção

#### **Engagement:**
- `get_comments` - Obtém comentários de um vídeo
- `draft_reply` - Cria resposta a comentário
- `post_reply` - Publica resposta a comentário

#### **Content Management:**
- `list_productions` - Lista todas as produções
- `get_production` - Obtém detalhes de uma produção
- `resume_production` - Retoma uma produção interrompida
- `repair_scene` - Repara uma cena específica

#### **Growth Experiments:**
- `create_experiment` - Cria experimento de crescimento
- `start_experiment` - Inicia experimento
- `get_experiments` - Lista experimentos

#### **Health & Readiness:**
- `check_readiness` - Verifica prontidão de produção
- `run_readiness_probe` - Executa probe de prontidão
- `get_health` - Verifica health do sistema

**Exemplo de uso:**
```javascript
// Ativar operador autônomo
{ tool: "youtube_agent_manage", args: { action: "activate_operator" } }

// Salvar estratégia do canal
{ tool: "youtube_agent_manage", args: { 
  action: "save_strategy",
  objective: "Criar o melhor canal de IA em português",
  audience: "Desenvolvedores e entusiastas de IA",
  content_pillars: ["Tutoriais", "Análises", "Notícias"],
  cadence_per_week: 3,
  videos_per_run: 2,
  default_format: "tutorial",
  default_length: "medium",
  primary_kpi: "subscribers",
  target_value: 1000,
  target_window_days: 28,
  monthly_budget: 250,
  outcome_currency: "USD"
} }

// Gerar um vídeo
{ tool: "youtube_agent_manage", args: { 
  action: "generate_video",
  topic: "Como usar o Samuel AI",
  style: "tutorial",
  length: "medium"
} }

// Aprovar conteúdo
{ tool: "youtube_agent_manage", args: { 
  action: "approve_content",
  content_id: "content-123",
  fact_checked: true,
  rights_confirmed: true,
  privacy_status: "private"
} }

// Publicar vídeo
{ tool: "youtube_agent_manage", args: { 
  action: "publish_video",
  content_id: "content-123",
  privacy_status: "public"
} }

// Obter analíticas do canal
{ tool: "youtube_agent_manage", args: { 
  action: "get_analytics",
  time_window: "7d"
} }

// Obter comentários de um vídeo
{ tool: "youtube_agent_manage", args: { 
  action: "get_comments",
  video_id: "VIDEO_ID"
} }
```

---

## 🚀 Como Usar com o Samuel AI

### **Exemplos de Conversa:**

```
Usuário: "Quero criar um canal do YouTube sobre IA"
Samuel: → Guia pelo processo de instalação e configuração

Usuário: "Instala o YouTube Automation Agent"
Samuel: → Chama youtube_agent_install com action="install"

Usuário: "Configura o YouTube Data API"
Samuel: → Chama youtube_agent_install com action="setup_youtube"

Usuário: "Define o provedor de IA como Gemini"
Samuel: → Chama youtube_agent_install com action="setup_ai_provider"

Usuário: "Inicia o YouTube Automation Agent"
Samuel: → Chama youtube_agent_install com action="start"

Usuário: "Cria uma estratégia para meu canal"
Samuel: → Chama youtube_agent_manage com action="save_strategy"

Usuário: "Ativa o operador autônomo"
Samuel: → Chama youtube_agent_manage com action="activate_operator"

Usuário: "Gera um vídeo sobre Samuel AI"
Samuel: → Chama youtube_agent_manage com action="generate_video"

Usuário: "Aprova o último conteúdo gerado"
Samuel: → Chama youtube_agent_manage com action="approve_content"

Usuário: "Publica o vídeo"
Samuel: → Chama youtube_agent_manage com action="publish_video"

Usuário: "Mostra as analíticas do meu canal"
Samuel: → Chama youtube_agent_manage com action="get_analytics"
```

---

## 📊 Workflow Recomendado

### **1. Setup Inicial**
```
1. Instalar o AgentTube
   → youtube_agent_install: install

2. Configurar credenciais do YouTube
   → youtube_agent_install: setup_youtube

3. Configurar provedor de IA
   → youtube_agent_install: setup_ai_provider

4. Iniciar o serviço
   → youtube_agent_install: start

5. Executar walkthrough
   → youtube_agent_install: run_walkthrough
```

### **2. Configuração do Canal**
```
1. Definir estratégia
   → youtube_agent_manage: save_strategy

2. Ativar operador autônomo
   → youtube_agent_manage: activate_operator
```

### **3. Operação Contínua**
```
1. Monitorar fila de geração
   → youtube_agent_manage: get_generation_status

2. Revisar conteúdos
   → youtube_agent_manage: get_review_queue

3. Aprovar conteúdos
   → youtube_agent_manage: approve_content

4. Analisar desempenho
   → youtube_agent_manage: get_analytics

5. Engajar com audiência
   → youtube_agent_manage: get_comments
   → youtube_agent_manage: draft_reply
   → youtube_agent_manage: post_reply
```

---

## 🎯 Agentes do YouTube Automation Agent

O sistema possui **8 agentes especializados** que trabalham em conjunto:

| Agente | Função | Descrição |
|--------|--------|-----------|
| **Content Strategy** | Estratégia | Analisa tendências, identifica tópicos, planeja calendário |
| **Script Writer** | Escrita | Gera scripts com hooks, narrativa, CTAs |
| **Thumbnail Designer** | Design | Cria thumbnails, executa variações A/B |
| **SEO Optimizer** | SEO | Palavras-chave, títulos, descrições, tags |
| **Production** | Produção | Coordena áudio TTS, imagens, montagem de vídeo |
| **Discoverability** | Discoverability | Auditoria de SEO (via DarkzSEO) |
| **Publishing** | Publicação | Uploads, agendamento, gerenciamento de playlists |
| **Analytics** | Análise | Acompanha desempenho, alimenta insights |

---

## 📈 Métricas e Analytics

### **Analíticas Disponíveis:**
- **Views** - Número de visualizações
- **Watch Hours** - Horas assistidas
- **Subscribers** - Inscritos ganhos/perdidos
- **Engagement Rate** - Taxa de engajamento
- **CTR** - Click-Through Rate
- **Retention** - Retenção por cena
- **Revenue** - Receita estimada (se monetizado)

### **Experimentos de Crescimento:**
- Teste A/B de titles e thumbnails
- Medição de impressões e cliques
- Limiar de 95% de evidência para adoção
- Restore automático do controle após teste

### **Scene-aware Retention:**
- Curva de retenção mapeada por cena
- Identificação de pontos de drop-off
- Análise de rewatch e strong-hold
- Recomendações de melhoria

---

## 🔒 Segurança e Boas Práticas

### **✅ O que o AgentTube FAZ:**
- ✅ Respeita o workflow de aprovação (nothing publishes without review)
- ✅ Armazena credenciais localmente (não na nuvem)
- ✅ Mantém histórico de todas as ações
- ✅ Fornece gates de qualidade e direitos
- ✅ Suporta fail-closed operations

### **❌ O que o AgentTube NÃO FAZ:**
- ❌ Não publica automaticamente sem aprovação
- ❌ Não exclui vídeos sem confirmação
- ❌ Não acessa dados que você não autorizou
- ❌ Não modifica vídeos já publicados

### **📋 Requisitos do YouTube:**
- Siga as [Diretrizes da Comunidade do YouTube](https://www.youtube.com/t/terms)
- Use apenas para **conteúdo legítimo**
- Respeite direitos autorais e marcas registradas
- Divulgue conteúdo gerado por IA quando aplicável

---

## 🛠 Provedores Suportados

### **Provedores de Texto (LLM):**
| Provedor | Modelo | URL Base | Custo |
|----------|--------|----------|-------|
| OpenAI | GPT-5.6 Sol, Terra, Luna | api.openai.com/v1 | Pago |
| OpenRouter | 400+ modelos | openrouter.ai/api/v1 | Varia |
| Google Gemini | 3.7 Flash, 3.1 Pro | via @google/genai SDK | Grátis/limite |
| Kimi (Moonshot) | K3, K2.7 Code | api.moonshot.ai/v1 | Pago |
| MiMo (Xiaomi) | V2.5 Pro | api.xiaomimimo.com/v1 | Pago |
| GLM (Zhipu) | GLM-5.3 | api.z.ai/api/paas/v4/ | Pago |
| Claude (Anthropic) | Claude Fable 5 | - | Pago |

### **Provedores de TTS (Áudio):**
| Provedor | Modelo | Qualidade |
|----------|--------|-----------|
| ElevenLabs | Eleven v3 | Premium |
| OpenAI | GPT-4o-mini-tts | Boa |
| Google Gemini | TTS | Boa |

### **Provedores de Imagem:**
| Provedor | Modelo | Tipo |
|----------|--------|------|
| OpenAI | GPT Image 2 | Premium |
| Google Gemini | 3.1 Flash Image | Grátis/limite |

### **Provedores de Vídeo (opcional):**
| Provedor | Modelo | Duração Máxima |
|----------|--------|----------------|
| Replicate | Seedance 2.5 | 4-30 segundos |
| MiniMax | H3 | 4-15 segundos |
| Google | Gemini Omni Flash | 3-10 segundos |
| Kuaishou | Kling v3 | 3-15 segundos |
| Alibaba | Wan 2.7 | 2-15 segundos |

**Nota:** O AgentTube usa **slideshow local** como padrão. Provedores de vídeo pagos são opcionais.

---

## 🎓 Aprendizado e Otimização

O sistema **aprende com o tempo** e melhora automaticamente:

### **1. Aprendizado Baseado em Desempenho:**
- Analisa 24h e 7 dias de métricas após publicação
- Compara com histórico do canal
- Identifica o que funciona melhor

### **2. Recomendações de Otimização:**
- Sugere melhorias de packaging (title + thumbnail)
- Recomenda alocação de orçamento por pilar de conteúdo
- Identifica formatos de melhor desempenho

### **3. Experimentos Controlados:**
- Testa variações de title/thumbnail
- Medição rigorosa de CTR
- Limiar de 95% de evidência
- Adoção apenas após aprovação explícita

---

## 📚 API e Integração

### **Endpoints Principais:**

| Endpoint | Método | Descrição |
|----------|--------|-----------|
| `/health` | GET | Health check |
| `/generate` | POST | Cria job de geração |
| `/api/jobs/:id` | GET | Status de um job |
| `/api/jobs/:id/resume` | POST | Retoma job interrompido |
| `/api/content` | GET | Lista conteúdos |
| `/api/content/:id` | GET | Detalhes do conteúdo |
| `/api/content/:id/approve` | POST | Aprova conteúdo |
| `/api/content/:id/schedule` | POST | Agenda conteúdo |
| `/api/content/:id/publish` | POST | Publica conteúdo |
| `/schedule` | GET | Fila de publicação |
| `/analytics` | GET | Analíticas do canal |
| `/api/analytics/:videoId` | GET | Analíticas de vídeo |
| `/api/retention/:videoId` | GET | Curva de retenção |
| `/api/operator/start` | POST | Ativa operador |
| `/api/operator/stop` | POST | Desativa operador |
| `/api/operator/strategy` | PUT | Salva estratégia |
| `/api/readiness` | GET | Verifica prontidão |
| `/api/readiness/run` | POST | Executa probe |
| `/api/experiments` | GET/POST | Gerencia experimentos |
| `/api/engagement/:videoId/comments` | GET | Obtém comentários |
| `/api/engagement/:videoId/draft-reply` | POST | Cria resposta |
| `/api/engagement/:videoId/post-reply` | POST | Publica resposta |

---

## 🐛 Resolução de Problemas

### **❌ Erros Comuns e Soluções:**

#### 1. **"Missing credentials for: an AI provider"**
```
Solução:
1. Configure pelo menos um provedor de IA no .env
2. Use: OPENAI_API_KEY, OPENROUTER_API_KEY ou GEMINI_API_KEY
```

#### 2. **"'ffmpeg' is not recognized" / sem vídeo .mp4**
```
Solução:
1. Execute: npm install (instala ffmpeg-static automaticamente)
2. Ou instale FFmpeg manualmente e defina FFMPEG_PATH
```

#### 3. **Vídeo marcado como "simulated"**
```
Solução:
1. Verifique as linhas com ✗ no startup capability check
2. Configure as credenciais ausentes
3. Verifique se o FFmpeg está instalado
```

#### 4. **"Processing publish queue" mas nada publicando**
```
Solução:
1. O conteúdo é publicado no horário agendado (padrão: 14h do dia seguinte)
2. Verifique a fila no dashboard
3. Aprovação é necessária antes da publicação
```

#### 5. **YouTube API quota exceeded**
```
Solução:
1. Verifique cotas no Google Cloud Console
2. Aumente a cota se necessário
3. Reduza a frequência de postagem
```

#### 6. **Content generation failed**
```
Solução:
1. Verifique se as chaves API estão corretas
2. Verifique o saldo/creditos do provedor
3. Verifique os logs em logs/
```

#### 7. **Publishing failed**
```
Solução:
1. Re-autentique os tokens OAuth do YouTube
2. Verifique as permissões no Google Cloud
3. Verifique o formato do vídeo
```

---

## 🎯 Dicas de Uso

### **1. Comece com o Walkthrough:**
```bash
cd external/youtube-automation-agent
npm run walkthrough
```
O walkthrough guia por toda a configuração e testa todas as credenciais.

### **2. Verifique Prontidão antes de Produção:**
```bash
curl -X POST http://localhost:3456/api/readiness/run \
  -H "Content-Type: application/json" \
  -d '{"includePaidMedia":false}'
```

### **3. Use o Dashboard:**
Acesse `http://localhost:3456` para:
- Visualizar status dos jobs
- Revisar conteúdos
- Analisar desempenho
- Gerenciar experimentos

### **4. Monitore o Aprendizado:**
- **Analytics → What the agent learned**: Veja insights baseados em dados
- **Analytics → Controlled Growth Experiments**: Teste variações
- **Analytics → Scene-aware retention**: Otimize por cena
- **Analytics → Outcome & ROI Studio**: Acompanhe KPIs

---

## 📖 Recursos Adicionais

- **GitHub:** https://github.com/darkzOGx/youtube-automation-agent
- **Documentação:** https://github.com/darkzOGx/youtube-automation-agent#readme
- **CHANGELOG:** https://github.com/darkzOGx/youtube-automation-agent/blob/master/CHANGELOG.md
- **Discussions:** https://github.com/darkzOGx/youtube-automation-agent/discussions

### **Outros Projetos do darkzOGx:**
- [darkzloop](https://github.com/darkzOGx/darkzloop): Terminal agent runner
- [darkzBOX](https://github.com/darkzOGx/darkzBOX): Open-source Instantly.ai clone
- [open-sales-researcher](https://github.com/darkzOGx/open-sales-researcher): Autonomous B2B research
- [darkzseo](https://github.com/darkzOGx/darkzseo): SEO tooling

---

## ✅ Conclusão

Com o **YouTube Automation Agent** integrado ao **Samuel AI**, você pode:

✅ **Automatizar completamente** a gestão do seu canal do YouTube
✅ **Criar conteúdos 24/7** com agentes de IA
✅ **Otimizar para SEO e discoverability**
✅ **Analisar desempenho** com métricas detalhadas
✅ **Engajar com sua audiência** de forma inteligente
✅ **Aprender e melhorar** continuamente

**Tudo com controle total sobre o que é publicado!**

---

*Documentação gerada em 17/09/2026*
*Para atualizar: peça ao Samuel "atualize a documentação do YouTube Automation Agent"*
