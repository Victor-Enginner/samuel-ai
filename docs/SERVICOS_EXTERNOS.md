# 🚀 Serviços Externos Integrados ao Samuel AI

## Índice

1. [Visão Geral](#1-visão-geral)
2. [YouTube Automation Agent - Automação de Canal YouTube](#2-youtube-automation-agent---automação-de-canal-youtube)
3. [FreeLLMAPI - Agregador de LLMs Gratuitos](#3-freellmapi---agregador-de-llms-gratuitos)
4. [CodeRabbit - Revisão de Código com IA](#4-coderabbit---revisão-de-código-com-ia)
5. [Flowise - Construtor Visual de Workflows](#5-flowise---construtor-visual-de-workflows)
6. [Open Notebook - Pesquisa com IA](#6-open-notebook---pesquisa-com-ia)
7. [OpenSEO - Plataforma SEO](#7-openseo---plataforma-seo)
8. [No-AI-Slop - Limpeza de Texto](#8-no-ai-slop---limpeza-de-texto)
9. [Coolify - PaaS Auto-hospedado](#9-coolify---paas-auto-hospedado)
10. [Twenty CRM - Gerenciamento de Relacionamento](#10-twenty-crm---gerenciamento-de-relacionamento)
11. [Configuração](#12-configuração)
12. [Uso com o Samuel AI](#13-uso-com-o-samuel-ai)
13. [Resolução de Problemas](#14-resolução-de-problemas)

---

## 1. Visão Geral

O Samuel AI agora suporte integração nativa com 8 serviços externos poderosos, permitindo que você:

- **Acesse 34+ provedores de LLM gratuitos** através de um único endpoint
- **Revise código automaticamente** com IA especializada
- **Crie workflows de IA** visualmente sem programar
- **Pesquise seus documentos** com IA local
- **Analise SEO** de sites e conteúdos
- **Limpe textos** removendo padrões de escrita de IA
- **Implante aplicações** fácilmente
- **Gerencie CRM** completo

Todas as integrações são **opcionais** e **modulares** - você pode usar apenas os serviços que precisa.

---

## 2. FreeLLMAPI - Agregador de LLMs Gratuitos

### 📌 O que é?

FreeLLMAPI é um proxy auto-hospedado que agrega **34+ provedores de LLM gratuitos** (635+ endpoints) em um único endpoint OpenAI-compatível, com:

- Roteamento inteligente automático
- Failover automático entre provedores
- Rastreamento de uso para ficar dentro dos limites gratuitos
- Suporte a 7.4 bilhões de tokens por mês (combined free tiers)

### 🔧 Instalação

```bash
# 1. Clone o repositório
git clone https://github.com/tashfeenahmed/freellmapi.git external/freellmapi

# 2. Navegue até a pasta
cd external/freellmapi

# 3. Instale dependências
npm install

# 4. Crie arquivo .env
cat > .env << EOF
PORT=8000
REQUIRE_API_KEY=false
LOG_LEVEL=info
EOF

# 5. Inicie o serviço
npm start
```

### ⚙ Configuração no Samuel AI

Adicione ao `.env`:

```bash
# FreeLLMAPI
FREELLMAPI_URL=http://localhost:8000/v1
FREELLMAPI_API_KEY=
FREELLMAPI_FAST_MODEL=qwen/qwen3-30b-a3b:free
FREELLMAPI_COMPLEX_MODEL=deepseek/deepseek-chat-v3-0324:free
FREELLMAPI_TOOLS_MODEL=mistralai/mistral-small-3.1-24b-instruct:free
```

### 🚀 Integração com Roteador

O FreeLLMAPI está **integrado ao roteador de LLMs** do Samuel AI! Ele será usado automaticamente nas cadeias:

- **fast**: `freellmapi_fast` para respostas rápidas
- **complex**: `freellmapi_complex` para tarefas complexas
- **tools**: `freellmapi_tools` para function-calling
- **reasoning**: `freellmapi` para roteamento genérico

### 📚 Documentação

- [Site Oficial](https://freellmapi.co)
- [GitHub](https://github.com/tashfeenahmed/freellmapi)

---

## 3. CodeRabbit - Revisão de Código com IA

### 📌 O que é?

CodeRabbit é uma plataforma de **revisão de código automatizada** com IA que:

- Faz revisões line-by-line de Pull Requests
- Detecta bugs, vulnerabilidades e problemas de estilo
- Suggests melhorias de código automaticamente
- Integra com GitHub, GitLab e Bitbucket

### 🔧 Instalação

```bash
# Instalar CLI globalmente
npm install -g @coderabbitai/cli

# Autenticar
coderabbit login
```

### ⚙ Configuração no Samuel AI

Adicione ao `.env`:

```bash
CODE_RABBIT_API_KEY=sua_chave_api_aqui
```

Obtenha sua chave em: [https://coderabbit.ai/settings/api](https://coderabbit.ai/settings/api)

### 💡 Tool Disponível: `coderabbit_review`

```javascript
// Exemplos de uso:

// 1. Revisar arquivo específico
{ tool: "coderabbit_review", args: { file_path: "src/app.js" } }

// 2. Revisar um commit
{ tool: "coderabbit_review", args: { commit_hash: "abc123" } }

// 3. Revisar um Pull Request
{ tool: "coderabbit_review", args: { pr_number: 42 } }

// 4. Revisar com foco específico
{ tool: "coderabbit_review", args: { 
  focus: "seguranca", 
  message: "Verifique vulnerabilidades de segurança" 
} }
```

**Parâmetros:**

| Parâmetro | Tipo | Descrição |
|----------|------|------------|
| `file_path` | string | Caminho do arquivo a revisar |
| `commit_hash` | string | Hash do commit |
| `pr_number` | number | Número do Pull Request |
| `message` | string | Mensagem para o revisor de IA |
| `focus` | enum | Área de foco: `seguranca`, `desempenho`, `estilo`, `boas-praticas`, `documentacao`, `testes`, `todos` |

### 📚 Documentação

- [Site Oficial](https://coderabbit.ai)
- [Documentação](https://docs.coderabbit.ai)
- [GitHub](https://github.com/coderabbitai)

---

## 4. Flowise - Construtor Visual de Workflows

### 📌 O que é?

Flowise é um **construtor visual low-code** para criar:

- Agentes de IA conversacionais
- Workflows de LLM complexos
- Pipelines de RAG (Retrieval-Augmented Generation)
- Sistemas multi-agentes

Tudo com uma interface drag-and-drop!

### 🔧 Instalação

```bash
# 1. Clone o repositório
git clone https://github.com/flowiseai/flowise.git external/flowise

# 2. Navegue até a pasta
cd external/flowise

# 3. Instale dependências
npm install

# 4. Inicie o serviço
npm run start
```

### ⚙ Configuração no Samuel AI

Adicione ao `.env`:

```bash
FLOWISE_URL=http://localhost:3000
FLOWISE_API_KEY=
```

### 💡 Tool Disponível: `flowise_execute`

```javascript
// Exemplos de uso:

// 1. Executar um fluxo específico
{ tool: "flowise_execute", args: { 
  flow_id: "meu-fluxo", 
  question: "Qual é a previsão do tempo hoje?" 
} }

// 2. Executar com histórico de conversa
{ tool: "flowise_execute", args: { 
  flow_id: "assistente-geral",
  question: "Conte mais sobre isso",
  history: [
    { message: "Olá", response: "Olá! Como posso ajudar?" },
    { message: "Fale sobre IA", response: "IA é incrível..." }
  ]
} }

// 3. Executar com configurações personalizadas
{ tool: "flowise_execute", args: { 
  flow_id: "meu-fluxo",
  question: "Analise este texto",
  overrideConfig: { temperature: 0.9, max_tokens: 2000 }
} }
```

**Parâmetros:**

| Parâmetro | Tipo | Descrição |
|----------|------|------------|
| `flow_id` | string | ID ou nome do fluxo |
| `question` | string | Pergunta ou entrada de texto |
| `chat_id` | string | ID da sessão de chat |
| `history` | array | Histórico de mensagens |
| `overrideConfig` | object | Configurações para substituir |

### 📚 Documentação

- [Site Oficial](https://flowise.ai)
- [GitHub](https://github.com/flowiseai/flowise)

---

## 5. Open Notebook - Pesquisa com IA

### 📌 O que é?

Open Notebook é uma **alternativa open-source ao NotebookLM** do Google, permitindo:

- Pesquisa em seus documentos, PDFs, vídeos e arquivos
- Análise de conteúdo multimodal
- Chat com seus materiais de pesquisa
- Geração de podcasts multi-speaker
- API REST completa para automação

### 🔧 Instalação

```bash
# 1. Clone o repositório
git clone https://github.com/lfnovo/open-notebook.git external/open-notebook

# 2. Navegue até a pasta
cd external/open-notebook

# 3. Copie o arquivo de exemplo
cp .env.example .env

# 4. Edite o .env (opcional)
# Configure suas chaves de API de provedores

# 5. Instale dependências
npm install

# 6. Inicie o serviço
npm run start
```

### ⚙ Configuração no Samuel AI

Adicione ao `.env`:

```bash
OPEN_NOTEBOOK_URL=http://localhost:3001
OPEN_NOTEBOOK_API_KEY=
```

### 💡 Tool Disponível: `open_notebook_search`

```javascript
// Exemplos de uso:

// 1. Pesquisar em seus documentos
{ tool: "open_notebook_search", args: { 
  query: "O que eu pesquisei sobre machine learning?",
  mode: "ask"
} }

// 2. Pesquisar em uma coleção específica
{ tool: "open_notebook_search", args: { 
  query: "Quais são os requirements do projeto?",
  collection_id: "projeto-x",
  mode: "chat"
} }

// 3. Ingressar e analisar um arquivo local
{ tool: "open_notebook_search", args: { 
  query: "Resume este documento",
  file_path: "./documentos/relatorio.pdf"
} }

// 4. Analisar com contexto adicional
{ tool: "open_notebook_search", args: { 
  query: "Explique esta parte",
  context: "Estou estudando sobre deep learning",
  mode: "analyze"
} }
```

**Parâmetros:**

| Parâmetro | Tipo | Descrição |
|----------|------|------------|
| `query` | string | Pergunta ou consulta |
| `collection_id` | string | ID da coleção específica |
| `file_path` | string | Caminho do arquivo local para ingressar |
| `file_url` | string | URL de um arquivo para ingressar |
| `mode` | enum | Modo: `chat`, `ask`, `analyze` |
| `context` | string | Contexto adicional |

### 📚 Documentação

- [Site Oficial](https://www.open-notebook.ai/)
- [Documentação](https://www.open-notebook.ai/get-started)
- [GitHub](https://github.com/lfnovo/open-notebook)

---

## 6. OpenSEO - Plataforma SEO

### 📌 O que é?

OpenSEO é uma **plataforma SEO open-source** alternativa ao Semrush e Ahrefs, oferecendo:

- Pesquisa de palavras-chave
- Análise de backlinks
- Acompanhamento de rank
- Auditoria de sites
- Análise de visibilidade em IA
- Integração com MCP para agentes de IA

### 🔧 Instalação

```bash
# 1. Clone o repositório
git clone https://github.com/every-app/open-seo.git external/open-seo

# 2. Navegue até a pasta
cd external/open-seo

# 3. Copie o arquivo de exemplo
if exist .env.example cp .env.example .env

# 4. Instale dependências
npm install

# 5. Inicie o serviço
npm run start
```

### ⚙ Configuração no Samuel AI

Adicione ao `.env`:

```bash
OPENSEO_URL=http://localhost:3002
OPENSEO_API_KEY=
```

### 💡 Tool Disponível: `openseo_analyze`

```javascript
// Exemplos de uso:

// 1. Pesquisa de palavras-chave
{ tool: "openseo_analyze", args: { 
  action: "keyword_research",
  query: "inteligência artificial",
  country: "BR",
  language: "pt"
} }

// 2. Análise de backlinks de um site
{ tool: "openseo_analyze", args: { 
  action: "backlink_analysis",
  url: "https://meusite.com",
  depth: "deep"
} }

// 3. Análise de concorrentes
{ tool: "openseo_analyze", args: { 
  action: "competitor_analysis",
  url: "https://meusite.com",
  competitor_urls: ["https://concorrente1.com", "https://concorrente2.com"]
} }

// 4. Auditoria de site
{ tool: "openseo_analyze", args: { 
  action: "site_audit",
  url: "https://meusite.com"
} }

// 5. Acompanhamento de rank
{ tool: "openseo_analyze", args: { 
  action: "rank_tracking",
  query: "meu produto",
  country: "BR"
} }
```

**Parâmetros:**

| Parâmetro | Tipo | Descrição |
|----------|------|------------|
| `action` | enum | Tipo de análise |
| `query` | string | Palavra-chave ou termo |
| `url` | string | URL do site/página |
| `competitor_urls` | array | Lista de URLs de concorrentes |
| `country` | string | País (código ISO) |
| `language` | string | Idioma (código ISO) |
| `depth` | enum | Profundidade: `quick`, `standard`, `deep` |

**Ações disponíveis:**
- `keyword_research` - Pesquisa de palavras-chave
- `backlink_analysis` - Análise de backlinks
- `competitor_analysis` - Análise de concorrentes
- `rank_tracking` - Acompanhamento de rank
- `site_audit` - Auditoria do site
- `ai_visibility` - Visibilidade em IA
- `content_analysis` - Análise de conteúdo

### 📚 Documentação

- [Site Oficial](https://openseo.so/)
- [GitHub](https://github.com/every-app/open-seo)

---

## 7. No-AI-Slop - Limpeza de Texto

### 📌 O que é?

No-AI-Slop é uma ferramenta que **remove 20+ padrões de "AI slop"** (escrita genérica de IA) de textos, mantendo a voz pessoal. Inclui:

- Frases introdutórias vagas
- Transições genéricas
- Palavras pomposas
- Clichês de negócios
- Uso excessivo de adjetivos

### 🔧 Instalação

**Opcional** - A tool `no_ai_slop_clean` funciona **localmente** sem precisar instalar nada!

Para usar a versão online:

```bash
# Instalar CLI globalmente
npm install -g no-ai-slop
```

### ⚙ Configuração no Samuel AI

Adicione ao `.env` (opcional, para versão online):

```bash
NO_AI_SLOP_API_URL=
```

### 💡 Tool Disponível: `no_ai_slop_clean`

```javascript
// Exemplos de uso:

// 1. Limpeza simples
{ tool: "no_ai_slop_clean", args: { 
  text: "Em um mundo em constante evolução, é indiscutível que..."
} }

// 2. Limpeza com idioma específico
{ tool: "no_ai_slop_clean", args: { 
  text: "In today's fast-paced world, it is undeniable that...",
  language: "en"
} }

// 3. Limpeza agressiva
{ tool: "no_ai_slop_clean", args: { 
  text: "Além disso, em um cenário cada vez mais dinâmico...",
  aggressiveness: "aggressive"
} }
```

**Parâmetros:**

| Parâmetro | Tipo | Descrição |
|----------|------|------------|
| `text` | string | Texto a ser limpo |
| `language` | enum | Idioma: `auto`, `pt`, `en` |
| `aggressiveness` | enum | Nível: `light`, `medium`, `aggressive` |

**Retorno:**

```javascript
{
  success: true,
  original_text: "...",
  cleaned_text: "...",
  statistics: {
    original_chars: 100,
    cleaned_chars: 75,
    chars_removed: 25,
    original_words: 20,
    cleaned_words: 15,
    words_removed: 5
  },
  message: "Texto limpo! Removidos aproximadamente 5 palavras de AI slop."
}
```

### 📚 Documentação

- [GitHub](https://github.com/petergyang/no-ai-slop)

---

## 8. Coolify - PaaS Auto-hospedado

### 📌 O que é?

Coolify é uma **plataforma PaaS auto-hospedada** alternativa ao Heroku, Vercel e Netlify, permitindo:

- Deploy de sites estáticos
- Deploy de aplicações full-stack
- Deploy de bancos de dados
- Gerenciamento de servidores
- +280 serviços one-click

### 🔧 Instalação

```bash
# 1. Clone o repositório
git clone https://github.com/coollabsio/coolify.git external/coolify

# 2. Navegue até a pasta
cd external/coolify

# 3. Copie o arquivo de exemplo
cp .env.example .env

# 4. Instale dependências
npm install

# 5. Inicie o serviço
npm run start
```

### ⚙ Configuração no Samuel AI

Adicione ao `.env`:

```bash
COOLIFY_URL=http://localhost:3000
COOLIFY_API_KEY=
```

Obtenha sua API key no painel do Coolify.

### 💡 Tool Disponível: `coolify_deploy`

```javascript
// Exemplos de uso:

// 1. Deploy de um repositório Git
{ tool: "coolify_deploy", args: { 
  action: "deploy",
  repository_url: "https://github.com/meu-usuario/meu-projeto.git",
  branch: "main",
  environment: { NODE_ENV: "production" }
} }

// 2. Redeploy de uma aplicação
{ tool: "coolify_deploy", args: { 
  action: "redeploy",
  application_id: "app-123",
  force_build: true
} }

// 3. Listar aplicações
{ tool: "coolify_deploy", args: { 
  action: "list"
} }

// 4. Verificar status
{ tool: "coolify_deploy", args: { 
  action: "status",
  application_id: "app-123"
} }

// 5. Obter logs
{ tool: "coolify_deploy", args: { 
  action: "logs",
  application_id: "app-123",
  tail: 200
} }

// 6. Remover aplicação
{ tool: "coolify_deploy", args: { 
  action: "delete",
  application_id: "app-123"
} }
```

**Parâmetros:**

| Parâmetro | Tipo | Descrição |
|----------|------|------------|
| `action` | enum | Ação a executar |
| `application_id` | string | ID da aplicação |
| `application_name` | string | Nome da aplicação |
| `repository_url` | string | URL do repositório Git |
| `branch` | string | Branch do repositório |
| `docker_image` | string | Imagem Docker |
| `environment` | object | Variáveis de ambiente |
| `force_build` | boolean | Forçar rebuild |
| `tail` | number | Linhas de log |

**Ações disponíveis:**
- `deploy` - Deploy de uma aplicação
- `redeploy` - Redeploy de uma aplicação
- `delete` - Remover uma aplicação
- `list` - Listar aplicações
- `status` - Verificar status
- `logs` - Obter logs

### 📚 Documentação

- [Site Oficial](https://coolify.io)
- [GitHub](https://github.com/coollabsio/coolify)

---

## 9. Twenty CRM - Gerenciamento de Relacionamento

### 📌 O que é?

Twenty é um **CRM open-source** alternativa ao Salesforce, oferecendo:

- Gerenciamento de contatos
- Gerenciamento de empresas
- Pipeline de negociações (deals)
- Gerenciamento de tarefas
- Dashboard customizável
- API completa

### 🔧 Instalação

```bash
# 1. Clone o repositório
git clone https://github.com/twentyhq/twenty.git external/twenty

# 2. Navegue até a pasta
cd external/twenty

# 3. Copie o arquivo de exemplo
cp .env.example .env

# 4. Instale dependências
npm install

# 5. Inicie o serviço
npm run start
```

### ⚙ Configuração no Samuel AI

Adicione ao `.env`:

```bash
TWENTY_URL=http://localhost:3000
TWENTY_API_KEY=
```

Obtenha sua API key no painel do Twenty.

### 💡 Tool Disponível: `twenty_crm`

```javascript
// Exemplos de uso:

// 1. Criar um contato
{ tool: "twenty_crm", args: { 
  action: "create_contact",
  first_name: "João",
  last_name: "Silva",
  email: "joao@exemplo.com",
  phone: "+55 11 99999-9999",
  company_id: "company-123"
} }

// 2. Buscar contatos
{ tool: "twenty_crm", args: { 
  action: "search_contacts",
  query: "João",
  limit: 10
} }

// 3. Criar uma empresa
{ tool: "twenty_crm", args: { 
  action: "create_company",
  company_name: "Empresa XYZ",
  company_domain: "empresa.com.br",
  email: "contato@empresa.com.br"
} }

// 4. Criar uma negociação
{ tool: "twenty_crm", args: { 
  action: "create_deal",
  deal_name: "Projeto Alpha",
  deal_amount: 10000,
  deal_currency: "BRL",
  deal_stage: "proposal"
} }

// 5. Criar uma tarefa
{ tool: "twenty_crm", args: { 
  action: "create_task",
  task_title: "Ligar para cliente",
  task_description: "Ligar para João sobre a proposta",
  task_due_date: "2026-09-20",
  task_priority: "high"
} }

// 6. Obter dashboard
{ tool: "twenty_crm", args: { 
  action: "get_dashboard"
} }
```

**Parâmetros:**

| Parâmetro | Tipo | Descrição |
|----------|------|------------|
| `action` | enum | Ação a executar |

**Ações para Contatos:**
- `create_contact` - Criar contato
- `update_contact` - Atualizar contato
- `search_contacts` - Buscar contatos

**Ações para Empresas:**
- `create_company` - Criar empresa
- `update_company` - Atualizar empresa
- `search_companies` - Buscar empresas

**Ações para Negociações:**
- `create_deal` - Criar negociação
- `update_deal` - Atualizar negociação
- `search_deals` - Buscar negociações

**Ações para Tarefas:**
- `create_task` - Criar tarefa
- `update_task` - Atualizar tarefa
- `search_tasks` - Buscar tarefas

**Outras:**
- `get_dashboard` - Obter dados do dashboard

### 📚 Documentação

- [Site Oficial](https://twenty.com)
- [GitHub](https://github.com/twentyhq/twenty)

---

## 10. Configuração

### 📁 Estrutura de Arquivos

```
samuel-ai/
├── .env                    # Configuração das chaves API
├── .env.example            # Exemplo de configuração
├── src/
│   ├── services/
│   │   └── external/
│   │       └── freellmapi.js  # Provider FreeLLMAPI
│   └── tools/
│       └── native/
│           ├── coderabbit_review.js    # CodeRabbit
│           ├── flowise_execute.js     # Flowise
│           ├── open_notebook_search.js # Open Notebook
│           ├── openseo_analyze.js      # OpenSEO
│           ├── no_ai_slop_clean.js     # No-AI-Slop
│           ├── coolify_deploy.js       # Coolify
│           └── twenty_crm.js           # Twenty CRM
└── scripts/
    └── install_external_services.bat  # Script de instalação
```

### 🔧 Variáveis de Ambiente

Todas as variáveis de configuração devem ser adicionadas ao arquivo `.env` do Samuel AI:

```bash
# ============================================================
# SERVIÇOS EXTERNOS INTEGRADOS
# ============================================================

# FreeLLMAPI
FREELLMAPI_URL=http://localhost:8000/v1
FREELLMAPI_API_KEY=
FREELLMAPI_FAST_MODEL=qwen/qwen3-30b-a3b:free
FREELLMAPI_COMPLEX_MODEL=deepseek/deepseek-chat-v3-0324:free
FREELLMAPI_TOOLS_MODEL=mistralai/mistral-small-3.1-24b-instruct:free

# CodeRabbit
CODE_RABBIT_API_KEY=

# Flowise
FLOWISE_URL=http://localhost:3000
FLOWISE_API_KEY=

# Open Notebook
OPEN_NOTEBOOK_URL=http://localhost:3001
OPEN_NOTEBOOK_API_KEY=

# OpenSEO
OPENSEO_URL=http://localhost:3002
OPENSEO_API_KEY=

# No-AI-Slop (opcional)
NO_AI_SLOP_API_URL=

# Coolify
COOLIFY_URL=http://localhost:3000
COOLIFY_API_KEY=

# Twenty CRM
TWENTY_URL=http://localhost:3000
TWENTY_API_KEY=
```

---

## 11. Uso com o Samuel AI

### 🎯 Como o Samuel AI usa os serviços

1. **Automaticamente**: O roteador de LLMs usa FreeLLMAPI como um dos providers
2. **Via Tools**: O Samuel AI pode chamar as tools específicas quando detecta a necessidade
3. **Via Comando Direto**: Você pode chamar as tools explicitamente

### 💬 Exemplos de Conversa

```
Usuário: "Revisa o código que eu acabei de modificar"
Samuel: Chama a tool `coderabbit_review` para revisar o código

Usuário: "Faz uma pesquisa sobre inteligência artificial nos meus documentos"
Samuel: Chama a tool `open_notebook_search` para pesquisar nos documentos do usuário

Usuário: "Qual é a melhor palavra-chave para o meu blog sobre IA?"
Samuel: Chama a tool `openseo_analyze` com action="keyword_research"

Usuário: "Limpa este texto, está muito genérico"
Samuel: Chama a tool `no_ai_slop_clean` para remover padrões de AI slop

Usuário: "Implanta o meu projeto no Coolify"
Samuel: Chama a tool `coolify_deploy` para fazer deploy

Usuário: "Cria um contato no CRM chamando João Silva"
Samuel: Chama a tool `twenty_crm` com action="create_contact"
```

### 🛠 Integração Customizada

Você pode criar **seus próprios workflows** combinando os serviços:

1. **Revisão de Código + Deploy**:
   - CodeRabbit revisa o código
   - Coolify faz deploy automaticamente após aprovação

2. **Pesquisa + SEO**:
   - Open Notebook pesquisa seus documentos
   - OpenSEO analisa as palavras-chave
   - Gera conteúdo otimizado

3. **Limpeza + Publicação**:
   - No-AI-Slop limpa o texto
   - Flowise publica em seus canais

---

## 12. Resolução de Problemas

### ❌ Erros Comuns

#### 1. Serviço não está rodando

**Erro:** `Connection refused` ou `ECONNREFUSED`

**Solução:**
- Verifique se o serviço está rodando
- Verifique a porta configurada
- Verifique o firewall

```bash
# Verificar se o serviço está rodando
netstat -ano | findstr :3000

# Ou usando lsof (Linux/Mac)
lsof -i :3000
```

#### 2. Chave API inválida

**Erro:** `Invalid API key` ou `Unauthorized`

**Solução:**
- Verifique se a chave API está correta
- Verifique se a chave não expirou
- Regener a chave se necessário

#### 3. Endereço incorreto

**Erro:** `Failed to fetch` ou `Network Error`

**Solução:**
- Verifique a URL configurada no .env
- Teste se o endpoint está acessível

```bash
# Testar conexão com curl
curl http://localhost:3000/api/v1/status
```

#### 4. Dependências não instaladas

**Erro:** `Cannot find module` ou `command not found`

**Solução:**
- Execute `npm install` na pasta do serviço
- Verifique se o Node.js está atualizado (recomendado: v18+)

#### 5. Porto já em uso

**Erro:** `Port already in use` ou `EADDRINUSE`

**Solução:**
- Mude a porta no arquivo .env do serviço
- Ou mate o processo que está usando a porta

```bash
# Encontrar e matar processo usando porta 3000
lsof -i :3000
kill -9 <PID>
```

### 🐛 Depuração

Habilite logs detalhados no .env do Samuel AI:

```bash
DEBUG=llm:router,tools:execute
LOG_LEVEL=debug
```

Verifique o arquivo `server.log` para mais detalhes.

### 🆘 Suporte

Para problemas específicos:

1. **FreeLLMAPI**: Consulte [GitHub Issues](https://github.com/tashfeenahmed/freellmapi/issues)
2. **CodeRabbit**: Consulte [Documentação](https://docs.coderabbit.ai)
3. **Flowise**: Consulte [Comunidade](https://github.com/flowiseai/flowise/discussions)
4. **Open Notebook**: Consulte [Discord](https://discord.gg/...)
5. **OpenSEO**: Consulte [GitHub](https://github.com/every-app/open-seo)
6. **Coolify**: Consulte [Documentação](https://coolify.io/docs)
7. **Twenty CRM**: Consulte [Comunidade](https://github.com/twentyhq/twenty/discussions)

---

## 📝 Histórico de Mudanças

| Data | Mudança | Versão |
|------|---------|--------|
| 2026-09-17 | Integração inicial de todos os 8 serviços | v1.0 |
| 2026-09-17 | FreeLLMAPI integrado ao roteador de LLMs | v1.0 |
| 2026-09-17 | Tools criadas para todos os serviços | v1.0 |
| 2026-09-17 | Script de instalação criado | v1.0 |

---

## 🎉 Conclusão

Com estas integrações, o Samuel AI se torna uma **plataforma completa de IA** que pode:

✅ Acessar centenas de modelos de IA gratuitamente
✅ Revisar código automaticamente
✅ Criar workflows visuais
✅ Pesquisar seus documentos
✅ Analisar SEO
✅ Limpar textos
✅ Implantar aplicações
✅ Gerenciar CRM

Tudo **localmente**, **sem depender de serviços externos** e com **controle total** sobre seus dados!

---

*Documentação gerada em 17/09/2026*
*Atualize esta documentação executando: "atualize a documentação dos serviços externos"*
