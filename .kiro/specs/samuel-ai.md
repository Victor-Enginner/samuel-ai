# Samuel AI — Assistente Cognitivo Local em PT-BR
## Spec Completa do Projeto

---

## Visão Geral

**Samuel AI** é um assistente de IA local, 100% gratuito, que roda no seu PC Windows.
Inspirado na arquitetura do Kerneo (Danilo Coimbra) e nas primitivas do OpenJarvis (Stanford),
o Samuel AI combina o melhor dos dois projetos num sistema único, em português, feito para você.

**Princípios fundamentais:**
- 🆓 100% gratuito — sem cartão, sem mensalidade, sem cloud obrigatória
- 🔒 Local-first — seus dados ficam no seu PC, nunca vão pra nuvem
- 🇧🇷 Português nativo — fala, entende e responde em PT-BR
- 🧠 Memória persistente — lembra de você entre sessões (SQLite local)
- ⚡ Auto-evolução — cria novas skills quando você pede
- 🖥️ Age no seu PC — abre programas, controla sistema, navega

---

## Requirements (Requisitos)

### R1 — Núcleo do Assistente (Core)
- [ ] R1.1 Servidor Node.js 20+ com HTTP + WebSocket (sem framework pesado)
- [ ] R1.2 Integração com LLM via API compatível com OpenAI (Groq free tier como padrão)
- [ ] R1.3 Fallback automático de providers: Groq → Gemini → Ollama (offline)
- [ ] R1.4 Pipeline de processamento com pelo menos 8 estágios discretos:
  - Arbiter (roteia: rápido vs profundo)
  - Reflex (resposta instantânea sem LLM para comandos triviais)
  - SkillFastPath (verifica se já existe skill para a tarefa)
  - PlanGeneration (gera plano de ação)
  - SelfCritique (revisa o próprio plano)
  - ApprovalGate (pede confirmação para ações sensíveis)
  - Execution (executa tools com retry e timeout)
  - Finalize (traduz erro técnico para linguagem humana)
- [ ] R1.5 System prompt configurável com personalidades (ex: formal, direto, amigável)
- [ ] R1.6 Arquivo `.env` para todas as chaves e configurações

### R2 — Memória Persistente (Kernel Palace)
- [ ] R2.1 Banco SQLite local em `data/samuel.db`
- [ ] R2.2 Camada de **Facts** — chave/valor sobre o usuário (CEP, preferências, contexto)
- [ ] R2.3 Camada de **History** — últimos N turnos da conversa
- [ ] R2.4 Camada de **Sessions** — estado por sessão (último plano, retry, contexto ativo)
- [ ] R2.5 Comandos de memória naturais:
  - "salva: meu CEP é 01310-100" → grava em Facts
  - "qual meu CEP?" → consulta Facts
  - "o que conversamos ontem?" → consulta History
- [ ] R2.6 API interna de memória: `memory.save(key, value)`, `memory.get(key)`, `memory.search(query)`

### R3 — Sistema de Skills (Auto-Evolução)
- [ ] R3.1 Skills são arquivos `.js` reais em `src/tools/user-tools/`
- [ ] R3.2 Skill creation: LLM gera código JS da skill quando usuário pede
- [ ] R3.3 Validação básica antes de executar skill nova (syntax check)
- [ ] R3.4 Skill iteration: "refaz a skill X" — LLM reescreve a skill com melhorias
- [ ] R3.5 Skill list: "quais skills você tem?" — lista todas as skills disponíveis
- [ ] R3.6 Skill remove: "remove a skill X" — deleta o arquivo
- [ ] R3.7 Skills nativas (out-of-the-box):
  - `system_app_open` — abre programas (calculadora, paint, vscode, etc.)
  - `system_info` — informações do sistema (CPU, RAM, hora, data)
  - `browser_open` — abre URLs no navegador padrão
  - `browser_search` — pesquisa no Google/DuckDuckGo
  - `web_search` — busca na web e retorna resumo
  - `file_io` — lê e escreve arquivos simples
  - `memory_op` — operações de memória (salvar, buscar, listar)
  - `skill_create` — cria nova skill dinamicamente
  - `skill_list` — lista skills disponíveis
  - `skill_remove` — remove uma skill

### R4 — Interface Web (Frontend)
- [ ] R4.1 Interface HTML/CSS/JS puro (sem framework, zero build step)
- [ ] R4.2 Chat em tempo real via WebSocket
- [ ] R4.3 Design escuro, limpo, responsivo
- [ ] R4.4 Indicador de "pensando..." durante processamento
- [ ] R4.5 Histórico de conversa visível na tela
- [ ] R4.6 Botão de microfone para voz (Web Speech API)
- [ ] R4.7 Configurações básicas acessíveis (provider LLM, personalidade)
- [ ] R4.8 Acesso em http://localhost:5070

### R5 — Pipeline de Voz (PT-BR nativo)
- [ ] R5.1 STT (Speech-to-Text) via Web Speech API do navegador — grátis, PT-BR
- [ ] R5.2 TTS (Text-to-Speech) via Web Speech Synthesis API — grátis, PT-BR
- [ ] R5.3 Botão push-to-talk na interface
- [ ] R5.4 Feedback visual durante gravação e síntese
- [ ] R5.5 (Opcional futuro) Wake word "Samuel" para ativar sem clicar

### R6 — Ações no Sistema (Windows)
- [ ] R6.1 Abrir aplicativos nativos por nome ("abre a calculadora")
- [ ] R6.2 Informações do sistema (hora, data, CPU, RAM, disco)
- [ ] R6.3 Abrir URLs no navegador padrão
- [ ] R6.4 Operações básicas de arquivo (ler, criar, listar pasta)
- [ ] R6.5 Executar scripts PowerShell simples (com aprovação do usuário)

### R7 — Configuração e Setup
- [ ] R7.1 Arquivo `config.json` para configurações do sistema
- [ ] R7.2 Script `install.bat` para setup automático no Windows
- [ ] R7.3 Script `start.bat` para iniciar o servidor
- [ ] R7.4 Suporte a múltiplos providers via `.env`:
  - Groq (free — padrão recomendado)
  - Google Gemini (free tier)
  - Ollama (offline local)
  - OpenRouter (pago, mas barato)
- [ ] R7.5 Documentação em PT-BR: `README.md`, `COMO-USAR.md`

---

## Design (Arquitetura)

```
┌─────────────────────────────────────────┐
│         Interface Web (Browser)          │
│   HTML/CSS/JS + Web Speech API (voz)    │
│         http://localhost:5070           │
└──────────────────┬──────────────────────┘
                   │ HTTP + WebSocket
                   ▼
┌─────────────────────────────────────────────────────────┐
│           SAMUEL AI — NÚCLEO (Node.js)                  │
│                                                         │
│  ┌─────────────────────────────────────────────────┐   │
│  │     Pipeline de 8 Estágios                      │   │
│  │  Arbiter → Reflex → SkillFastPath → Plan →      │   │
│  │  Critique → Approval → Execute → Finalize       │   │
│  └─────────────────────────────────────────────────┘   │
│                                                         │
│  ┌──────────────┐  ┌──────────────┐  ┌─────────────┐  │
│  │   Memória    │  │    Skills    │  │ Personalid. │  │
│  │  (SQLite)    │  │  (JS files)  │  │  (prompts)  │  │
│  │  Facts       │  │  user-tools/ │  │  formal     │  │
│  │  History     │  │  native/     │  │  amigável   │  │
│  │  Sessions    │  │  auto-create │  │  direto     │  │
│  └──────────────┘  └──────────────┘  └─────────────┘  │
│                                                         │
│  ┌─────────────────────────────────────────────────┐   │
│  │  LLM Router (com fallback automático)           │   │
│  │  Groq (free) → Gemini (free) → Ollama (local)   │   │
│  └─────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────┘
                   │
                   ▼
┌─────────────────────────────────────────┐
│         Ações no Windows                │
│  Abrir apps • Browser • Sistema • Arquivos │
│  PowerShell • Skills personalizadas     │
└─────────────────────────────────────────┘
```

### Estrutura de Pastas

```
samuel-ai/
├── .env                          # Chaves e configurações (nunca no git!)
├── .gitignore
├── config.json                   # Configurações do sistema
├── package.json
├── install.bat                   # Setup automático Windows
├── start.bat                     # Iniciar servidor
├── README.md                     # Documentação PT-BR
├── COMO-USAR.md                  # Guia de uso simples
│
├── src/
│   ├── server.js                 # Servidor HTTP + WebSocket principal
│   ├── pipeline/                 # Os 8 estágios do pipeline
│   │   ├── arbiter.js
│   │   ├── reflex.js
│   │   ├── skillFastPath.js
│   │   ├── planGeneration.js
│   │   ├── selfCritique.js
│   │   ├── approvalGate.js
│   │   ├── execution.js
│   │   └── finalize.js
│   ├── memory/                   # Kernel Palace (memória persistente)
│   │   ├── index.js              # API pública de memória
│   │   ├── facts.js              # Camada Facts (chave/valor)
│   │   ├── history.js            # Camada History (turnos)
│   │   └── sessions.js           # Camada Sessions
│   ├── llm/                      # LLM Router
│   │   ├── router.js             # Roteador com fallback
│   │   ├── providers/
│   │   │   ├── groq.js
│   │   │   ├── gemini.js
│   │   │   └── ollama.js
│   ├── tools/                    # Sistema de tools/skills
│   │   ├── loader.js             # Carrega todas as tools
│   │   ├── executor.js           # Executa tools com retry/timeout
│   │   ├── native/               # Tools nativas (sempre presentes)
│   │   │   ├── system_app_open.js
│   │   │   ├── system_info.js
│   │   │   ├── browser_open.js
│   │   │   ├── browser_search.js
│   │   │   ├── web_search.js
│   │   │   ├── file_io.js
│   │   │   ├── memory_op.js
│   │   │   ├── skill_create.js
│   │   │   ├── skill_list.js
│   │   │   └── skill_remove.js
│   │   └── user-tools/           # Skills criadas pelo usuário (auto-geradas)
│   │       └── .gitkeep
│   └── personas/                 # Personalidades do assistente
│       ├── index.js
│       ├── formal.js
│       ├── amigavel.js
│       └── direto.js
│
├── public/                       # Frontend (HTML/CSS/JS)
│   ├── index.html
│   ├── style.css
│   └── app.js
│
└── data/                         # Dados locais (nunca no git!)
    └── samuel.db                 # SQLite — memória persistente
```

---

## Tasks (Tarefas de Implementação)

### Fase 1 — Fundação (MVP funcional)

#### Task 1: Estrutura base do projeto
- Criar `package.json` com dependências mínimas
- Criar `.gitignore` protegendo `.env` e `data/`
- Criar `.env.example` com todos os campos necessários
- Criar `config.json` com configurações padrão
- Criar `install.bat` e `start.bat`

#### Task 2: Servidor HTTP + WebSocket
- Criar `src/server.js` com servidor HTTP nativo Node.js
- Implementar WebSocket para comunicação em tempo real com o frontend
- Rota GET `/` serve o frontend
- Rota POST `/chat` para mensagens HTTP (fallback)
- Rota GET `/health` para verificar se está rodando
- Porta padrão: 5070

#### Task 3: LLM Router com fallback
- Criar `src/llm/router.js` com suporte a múltiplos providers
- Provider Groq (free) como padrão — modelo `llama-3.3-70b-versatile`
- Provider Gemini (free) como fallback 1
- Provider Ollama (offline) como fallback 2
- Fallback automático: se um provider falha, tenta o próximo
- Configuração via `.env`

#### Task 4: Memória persistente (Kernel Palace)
- Criar banco SQLite em `data/samuel.db`
- Implementar tabela `facts` (id, key, value, created_at, updated_at)
- Implementar tabela `history` (id, session_id, role, content, timestamp)
- Implementar tabela `sessions` (id, session_id, key, value, timestamp)
- API: `memory.save(key, value)`, `memory.get(key)`, `memory.search(query)`, `memory.getHistory(n)`

#### Task 5: Sistema de Tools nativas
- Criar `src/tools/loader.js` — carrega todas as tools de native/ e user-tools/
- Criar `src/tools/executor.js` — executa tool com retry (3x) e timeout (30s)
- Implementar as 10 tools nativas listadas em R3.7
- Formato padrão de tool: `{ name, description, parameters, execute(params) }`

#### Task 6: Pipeline de 8 estágios
- Implementar cada estágio como módulo independente
- Estágios conectados em sequência pelo `src/server.js`
- Cada estágio retorna `{ continue: bool, result?, modified_input? }`
- Log de cada estágio para debugging

#### Task 7: Frontend (Interface Web)
- Criar `public/index.html` com layout de chat
- Criar `public/style.css` com design escuro e responsivo
- Criar `public/app.js` com WebSocket client e Web Speech API
- Chat com histórico visível, indicador de "pensando...", botão de microfone
- Sem dependências externas (zero CDN, zero framework)

### Fase 2 — Auto-Evolução

#### Task 8: Skill creation dinâmica
- Implementar `skill_create` tool completa
- LLM recebe nome + descrição da skill desejada
- LLM gera código JS da skill no formato padrão
- Validação de sintaxe antes de salvar
- Salva em `src/tools/user-tools/nome_da_skill.js`
- Confirma com usuário antes de ativar

#### Task 9: Personalidades
- Implementar sistema de personas configurável
- 3 personas iniciais: formal (padrão), amigável, direto
- Troca de persona: "muda pra modo amigável"
- System prompt específico por persona

### Fase 3 — Polimento

#### Task 10: Documentação e setup
- `README.md` completo em PT-BR
- `COMO-USAR.md` — guia de uso simples (para leigos)
- `install.bat` — instala Node.js se necessário, instala deps, configura .env
- Comandos de exemplo documentados

---

## Providers Gratuitos (Prioridade)

| Provider | Modelo | Free Tier | Velocidade | Setup |
|----------|--------|-----------|------------|-------|
| **Groq** | llama-3.3-70b-versatile | ✅ Sim | 🚀 Ultra-rápido | console.groq.com — login Google |
| **Gemini** | gemini-2.5-flash | ✅ Sim | ⚡ Rápido | aistudio.google.com — login Google |
| **Ollama** | llama3.3, qwen2.5:7b | ✅ Offline | 🐢 Depende da GPU | ollama.com |

**Recomendação:** Groq como provider principal (sem cartão, ultra-rápido, free tier generoso).

---

## Exemplos de Uso (após implementado)

```
Você:    "que horas são?"
Samuel:  São 14h32 de terça-feira, 9 de junho de 2026.

Você:    "salva: meu provedor de internet é NET 200mb"
Samuel:  ✓ Anotado. Gravei que seu provedor é NET 200mb.

Você:    "qual meu provedor de internet?"
Samuel:  Seu provedor de internet é NET 200mb.

Você:    "abre o chrome"
Samuel:  ✓ Chrome aberto.

Você:    "cria uma skill que tira screenshot da tela"
Samuel:  ✨ Criando skill "screenshot"...
         Código gerado. Deseja revisar antes de ativar?

Você:    "tira um screenshot"
Samuel:  ✓ Screenshot salvo em C:\Users\...\Desktop\screenshot_14h32.png
```

---

## Referências e Inspirações

- **Kerneo Lite** (Danilo Coimbra) — https://github.com/vjdanilocoimbra/Kerneo — MIT
- **Kerneo: Engenharia de Agentes Locais** — livro técnico, 503 páginas, arquitetura de referência
- **OpenJarvis** (Stanford Scaling Intelligence Lab) — https://github.com/open-jarvis/OpenJarvis — framework de agentes on-device
- **ReAct paper** (Yao et al. 2022) — loop raciocínio + ação
- **Reflexion paper** (Shinn et al. 2023) — auto-melhoria via reflexão
