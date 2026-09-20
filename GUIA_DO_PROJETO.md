# 📖 SAMUEL AI — GUIA COMPLETO DO PROJETO
### Arquitetura, Desenvolvimento e Funcionamento Interno

---

## ÍNDICE

1. [Visão Geral](#1-visão-geral)
2. [Arquitetura em Camadas](#2-arquitetura-em-camadas)
3. [Workflow Visual — Fluxo de uma Mensagem](#3-workflow-visual--fluxo-de-uma-mensagem)
4. [O Pipeline de 10 Estágios](#4-o-pipeline-de-10-estágios)
5. [Sistema de Memória](#5-sistema-de-memória)
6. [Roteador de LLMs](#6-roteador-de-llms)
7. [Sistema de Voz (TTS + STT)](#7-sistema-de-voz-tts--stt)
8. [Sistema de Tools (Ferramentas)](#8-sistema-de-tools-ferramentas)
9. [Frontend — Interface Web](#9-frontend--interface-web)
10. [Módulo de Aprendizado](#10-módulo-de-aprendizado)
11. [Estrutura de Arquivos](#11-estrutura-de-arquivos)
12. [Stack Tecnológico Completo](#12-stack-tecnológico-completo)
13. [Histórico de Decisões de Desenvolvimento](#13-histórico-de-decisões-de-desenvolvimento)
14. [Como Estudar o Código](#14-como-estudar-o-código)
15. [Novas Integrações (2026-09-17)](#15-novas-integrações-2026-09-17)

---

## 1. VISÃO GERAL

O **Samuel AI** é um assistente de inteligência artificial pessoal que roda 100% no seu próprio computador Windows. Ele não é uma caixa de chat comum — ele é um **agente cognitivo** que:

- Fala e ouve em Português Brasileiro
- Executa ações reais no computador (abre apps, faz buscas, controla arquivos)
- Lembra do que você disse em conversas anteriores
- Aprende seus padrões de uso ao longo do tempo
- Usa múltiplos modelos de IA em sequência com fallback automático
- Cria e executa novas "skills" (habilidades) que você inventa

```
┌─────────────────────────────────────────────────────────────┐
│                     SAMUEL AI v1.0                          │
│                                                             │
│   "Um assistente que vive no seu PC, não na nuvem"          │
│                                                             │
│   ✓ 100% local (sem enviar dados para terceiros)            │
│   ✓ Voz PT-BR nativa (Piper TTS, offline)                   │
│   ✓ Memória persistente entre sessões                       │
│   ✓ Executa ações reais no Windows                          │
│   ✓ Aprende com você ao longo do tempo                      │
│   ✓ 10+ provedores de LLM com failover automático           │
└─────────────────────────────────────────────────────────────┘
```

---

## 2. ARQUITETURA EM CAMADAS

O projeto é dividido em **5 camadas**, cada uma com responsabilidade específica:

```
┌══════════════════════════════════════════════════════════════╗
║                    CAMADA 5 — INTERFACE                      ║
║  Browser (HTML + CSS + JS)  ·  Voice Mode (Three.js)        ║
╠══════════════════════════════════════════════════════════════╣
║                    CAMADA 4 — SERVIDOR                       ║
║  Node.js HTTP/HTTPS + WebSocket  ·  server.js               ║
╠══════════════════════════════════════════════════════════════╣
║                    CAMADA 3 — COGNIÇÃO                       ║
║  Pipeline 10 Estágios  ·  LLM Router  ·  Personas           ║
╠══════════════════════════════════════════════════════════════╣
║                    CAMADA 2 — MEMÓRIA                        ║
║  SQLite (Facts/History)  ·  ChromaDB (Semântico)            ║
║  Embeddings (@xenova/transformers)                          ║
╠══════════════════════════════════════════════════════════════╣
║                    CAMADA 1 — EXECUÇÃO                       ║
║  Tools Nativas  ·  Skills do Usuário  ·  Python Scripts     ║
║  TTS (Piper/edge-tts)  ·  STT (WebSpeech/Whisper)           ║
╚══════════════════════════════════════════════════════════════╝
```

---

## 3. WORKFLOW VISUAL — FLUXO DE UMA MENSAGEM

Aqui está o que acontece desde o momento que você fala até ouvir a resposta:

```
VOCÊ FALA
    │
    ▼
┌───────────────────────────────────────────────────────────┐
│  BROWSER — STT (Speech-to-Text)                           │
│  Web Speech API (Chrome) ou Whisper (Python offline)      │
│  Transcreve sua voz em texto                              │
└───────────────────┬───────────────────────────────────────┘
                    │ texto
                    ▼
┌───────────────────────────────────────────────────────────┐
│  WEBSOCKET → server.js                                    │
│  Recebe { type: 'message', text: '...', voice: 'faber' }  │
└───────────────────┬───────────────────────────────────────┘
                    │
                    ▼
┌═══════════════════════════════════════════════════════════╗
║              PIPELINE COGNITIVO (10 estágios)             ║
║                                                           ║
║  [1] emotionDetect  → detecta humor do usuário            ║
║       │                                                   ║
║  [2] arbiter        → simples ou complexo?                ║
║       │                                                   ║
║  [3] reflex         → resposta instantânea? (sem LLM)     ║
║       │ (se não resolveu)                                 ║
║  [4] responseCache  → já respondeu isso antes?            ║
║       │ (se não tem cache)                                ║
║  [5] skillFastPath  → é um comando direto?                ║
║       │ (se não reconheceu)                               ║
║  [6] planGeneration → chama LLM com contexto completo     ║
║       │                                                   ║
║  [7] selfCritique   → a resposta é boa o suficiente?      ║
║       │                                                   ║
║  [8] approvalGate   → precisa de confirmação humana?      ║
║       │                                                   ║
║  [9] execution      → executa tools se o plano pediu      ║
║       │                                                   ║
║  [10] finalize      → monta resposta final                ║
╚═══════════════════════════════════════════════════════════╝
                    │
                    ▼
┌───────────────────────────────────────────────────────────┐
│  server.js — pós-processamento                            │
│  ├── Salva no histórico (SQLite)                          │
│  ├── Indexa na memória semântica (ChromaDB)               │
│  ├── Executa reflexão cognitiva (aprende fatos)           │
│  └── Divide resposta em chunks para TTS                   │
└───────────┬──────────────────────────┬────────────────────┘
            │ texto                    │ áudio (chunks)
            ▼                          ▼
┌─────────────────────┐    ┌─────────────────────────────────┐
│  WebSocket →        │    │  TTS (Text-to-Speech)           │
│  Browser mostra     │    │  splitIntoTTSChunks()           │
│  resposta em texto  │    │  ├── Chunk 1 → Piper ONNX       │
└─────────────────────┘    │  ├── Chunk 2 → Piper ONNX       │
                           │  └── Chunk N → Piper ONNX       │
                           │  Cada chunk → base64 → Browser  │
                           └────────────┬────────────────────┘
                                        │
                                        ▼
                           ┌────────────────────────┐
                           │  audioQueue → toca     │
                           │  sequencialmente       │
                           │  na fila               │
                           └────────────────────────┘
                                        │
                                        ▼
                                  VOCÊ OUVE 🔊
```

---

## 4. O PIPELINE DE 10 ESTÁGIOS

O coração do Samuel AI. Cada mensagem passa por até 10 etapas em sequência. Qualquer estágio pode retornar `stop: true` para pular os estágios seguintes e responder mais rápido.

### Estágio 1 — emotionDetect
**Arquivo:** `src/pipeline/emotionDetect.js`
**O que faz:** Analisa o tom emocional da mensagem. Detecta: neutro, frustrado, feliz, urgente.
**Por que existe:** Permite que o Samuel ajuste o tom da resposta — se você estiver frustrado, ele responde com mais cuidado.
```
"não tá funcionando de jeito nenhum!!!"  →  emoção: frustrado
"boa tarde tudo bem"                      →  emoção: neutro
```

### Estágio 2 — Arbiter (Árbitro)
**Arquivo:** `src/pipeline/arbiter.js`
**O que faz:** Decide se a mensagem é "simples" ou "complexa". Usa **duas camadas**:

**Camada 1 — Regex (instantâneo, custo zero):**
```
"oi" → simples (bate no padrão /^(oi|olá)/)
"abre o spotify" → complexo (bate no padrão /^(abre|abrir)/)
```

**Camada 2 — Embeddings (quando regex não decide):**
O Arbiter tem 30+ exemplos rotulados. Para mensagens ambíguas, calcula a similaridade semântica com esses exemplos e decide qual "grupo" a mensagem pertence.
```
"pode me ajudar com uma coisa?" → compara com exemplos → provavelmente "simple"
```
**Por que importa:** Perguntas simples pulam estágios pesados → resposta em <100ms.

### Estágio 3 — Reflex (Reflexo)
**Arquivo:** `src/pipeline/reflex.js`
**O que faz:** Para mensagens simples que o Arbiter identificou, responde **sem chamar nenhum LLM**.
```
"que horas são?"    → responde direto: "São 21h30 de segunda-feira, 9 de junho."
"bom dia"           → "Bom dia, Victor! Posso te ajudar com algo?"
"obrigado"          → "De nada! Se precisar de mais, é só falar."
```
**Custo:** Zero tokens. Zero chamada de API. Resposta em <5ms.

### Estágio 4 — ResponseCache
**Arquivo:** `src/pipeline/responseCache.js`
**O que faz:** Verifica se essa pergunta já foi feita antes. Se sim, retorna a resposta do cache.
**Como funciona:** Usa embeddings para comparar não por texto exato, mas por **significado**:
```
"qual é sua versão?" e "que versão você tem?" → mesma resposta do cache
```

### Estágio 5 — SkillFastPath (Atalho de Skill)
**Arquivo:** `src/pipeline/skillFastPath.js`
**O que faz:** Detecta se a mensagem é um comando direto para uma skill conhecida.
```
"abre o bloco de notas" → detecta → executa abre_bloco_de_notas.js → responde
```
Evita que o LLM fique "pensando" sobre como abrir o bloco de notas quando já existe uma skill exata para isso.

### Estágio 6 — PlanGeneration (Geração de Plano)
**Arquivo:** `src/pipeline/planGeneration.js`
**O que faz:** O estágio mais importante. Monta um prompt completo em 7 partes e chama o LLM.

**Estrutura do prompt (7 partes):**
```
1. IDENTIDADE  → "Você é Samuel, assistente pessoal do Victor..."
2. ESCOPO      → "Você PODE abrir apps, fazer buscas, executar scripts..."
3. INPUT       → Histórico da conversa + fatos conhecidos sobre o usuário
4. OUTPUT      → "Responda em PT-BR, máximo 3 parágrafos..."
5. TOOLS       → Lista de todas as ferramentas disponíveis
6. FALHA       → "Se não conseguir, diga explicitamente o que não funcionou"
7. EXEMPLOS    → Exemplos de chamadas de tool corretas
```

**Persona por voz:** A identidade muda conforme a voz selecionada:
- `faber/cadu/jeff` → Samuel profissional
- `jarvis` → JARVIS do Tony Stark
- `morpheus` → Filosofia profunda
- `hal9000` → HAL 9000 de 2001

### Estágio 7 — SelfCritique (Auto-crítica)
**Arquivo:** `src/pipeline/selfCritique.js`
**O que faz:** Avalia se o plano gerado é coerente antes de executar. Se a resposta for muito vaga, pede um novo plano.

### Estágio 8 — ApprovalGate (Portão de Aprovação)
**Arquivo:** `src/pipeline/approvalGate.js`
**O que faz:** Antes de executar ações potencialmente perigosas (deletar arquivo, fechar processo), pausa e aguarda confirmação explícita do usuário.

### Estágio 9 — Execution (Execução)
**Arquivo:** `src/pipeline/execution.js`
**O que faz:** Executa as ferramentas que o LLM solicitou no plano. Interpreta as chamadas de função e as executa uma a uma.
```
LLM disse: { tool: "browser_search", params: { query: "clima de hoje" } }
Execution: chama browser_search com esse query → retorna resultado → insere no contexto
```

### Estágio 10 — Finalize
**Arquivo:** `src/pipeline/finalize.js`
**O que faz:** Monta a resposta final com os resultados das tools, formata para exibição.

---

## 5. SISTEMA DE MEMÓRIA

O Samuel tem **3 tipos de memória** diferentes, como um ser humano real:

```
┌─────────────────────────────────────────────────────────────┐
│                   SISTEMA DE MEMÓRIA                        │
│                                                             │
│  ┌─────────────────┐  ┌─────────────────┐  ┌────────────┐  │
│  │  MEMÓRIA        │  │  MEMÓRIA        │  │  MEMÓRIA   │  │
│  │  IMEDIATA       │  │  PERSISTENTE    │  │  SEMÂNTICA │  │
│  │  (RAM)          │  │  (SQLite)       │  │ (ChromaDB) │  │
│  │                 │  │                 │  │            │  │
│  │  Histórico      │  │  Facts do       │  │  Busca por │  │
│  │  da sessão      │  │  usuário:       │  │  significa-│  │
│  │  atual          │  │  nome, prefs,   │  │  do, não   │  │
│  │                 │  │  projetos...    │  │  por texto │  │
│  │  Apagado ao     │  │  Permanente     │  │  exato     │  │
│  │  fechar         │  │  entre sessões  │  │            │  │
│  └─────────────────┘  └─────────────────┘  └────────────┘  │
└─────────────────────────────────────────────────────────────┘
```

### Memória Imediata
Guardada em RAM durante a sessão. As últimas 10 mensagens são injetadas no prompt de cada chamada ao LLM, dando "memória de curto prazo".

### Memória Persistente (SQLite)
**Arquivo:** `src/memory/index.js`, banco: `data/samuel.db`

Três tabelas principais:
```sql
facts          → { key: "nome", value: "Victor" }
               → { key: "projeto_principal", value: "Samuel AI" }
               → { key: "prefere_tema_escuro", value: "true" }

history        → todas as mensagens de todas as sessões
               → usadas para contexto cross-session

user_settings  → configurações: voz, persona, threshold do microfone
```

**Como facts são aprendidos:** O módulo `reflect.js` roda em background após cada resposta. Ele analisa a conversa e extrai fatos novos:
```
Você disse: "pode me chamar de Vic"
reflect.js → chama LLM → extrai → facts.set("apelido", "Vic")
```

### Memória Semântica (ChromaDB + Embeddings)
**Arquivo:** `src/memory/semantic.js`, `src/memory/embeddings.js`

Cada conversa é indexada como um vetor matemático. Quando você pergunta algo, o sistema busca conversas anteriores com **significado similar** (não texto igual):
```
Você pergunta: "o que eu falei sobre o meu projeto?"
→ busca semântica → encontra conversa de 3 dias atrás onde falou do Samuel AI
→ injeta contexto no prompt do LLM
```

**Tecnologia:** `@xenova/transformers` rodando o modelo `Xenova/all-MiniLM-L6-v2` localmente.
Cada texto vira um vetor de 384 dimensões. Similaridade = coseno entre vetores.

---

## 6. ROTEADOR DE LLMs

**Arquivo:** `src/llm/router.js`

O Samuel nunca depende de um único modelo de IA. Se um falha ou atinge limite, o próximo assume automaticamente.

```
┌─────────────────────────────────────────────────────────────┐
│                    LLM ROUTER                               │
│                                                             │
│  Perfil SIMPLES (velocidade):                               │
│  Groq 8b → OpenRouter Llama → OpenRouter auto →             │
│  Mistral → Gemini → HuggingFace → Odysseus → Ollama         │
│                                                             │
│  Perfil COMPLEXO (qualidade):                               │
│  Gemini Flash → Gemini Pro → Groq 70b →                     │
│  DeepSeek R1 → OpenRouter → OpenAI → Odysseus → Ollama      │
│                                                             │
│  Perfil TOOLS (função calling):                             │
│  Gemini → Groq 70b → OpenRouter Llama →                     │
│  OpenAI → Mistral → Odysseus → Qwen local                   │
│                                                             │
│  Perfil OFFLINE (sem internet):                             │
│  Odysseus → Ollama                                          │
└─────────────────────────────────────────────────────────────┘
```

**Sistema de Cooldown:** Quando um provider retorna erro 429 (rate limit), ele é bloqueado por 60 segundos. O router pula direto para o próximo da cadeia.

```
Gemini retorna 429
→ ⏳ gemini em cooldown por 60s
→ ⏭ próxima mensagem vai direto para Groq
→ Gemini volta automaticamente após 60s
```

**Provedores configurados no .env:**
| Provider | Modelo | Tipo | Limite free |
|---|---|---|---|
| Groq | llama-3.1-8b-instant | fast | 30 req/min |
| Groq Large | llama-3.3-70b-versatile | capable | 30 req/min |
| Gemini | gemini-2.5-flash | capable | pago = alto |
| OpenRouter | openrouter/auto | balanced | 20 req/min, 28+ modelos |
| Mistral | mistral-small | balanced | free tier |
| HuggingFace | llama-3.1-70b | balanced | 2000 req/dia |
| Odysseus | local (porta 7000) | local | sem limite |
| Ollama | qwen2.5:7b | offline | sem limite |

---

## 7. SISTEMA DE VOZ (TTS + STT)

### TTS — Text to Speech (Samuel fala)

**Fluxo completo:**
```
Resposta longa do LLM
         │
         ▼
  splitIntoTTSChunks()    ← server.js
  ├── Remove markdown, código, emojis
  ├── Divide em frases de ~280 chars
  └── Gera: ["Olá senhor.", "O sistema está funcionando.", "..."]
         │
         ▼ (para cada chunk)
  generateTTS(chunk, "faber")   ← src/tts/index.js
         │
         ├── isPiper? (faber/cadu/jeff/edresson)
         │   └── execFileAsync(python, [tts_generate.py, texto, voz, arquivo])
         │       └── PiperVoice.load(pt_BR-faber-medium.onnx)
         │           └── sintetiza → salva .wav
         │
         └── isEdge? (jarvis)
             └── TTS Daemon (processo Python persistente)
                 └── edge_tts.Communicate(texto) → salva .mp3
         │
         ▼
  base64(audio) → WebSocket → Browser
         │
         ▼
  audioQueue.enqueue(chunk)
  _nextInQueue() → toca chunk 1 → termina → toca chunk 2 → ...
```

**Vozes disponíveis:**
| ID | Nome | Engine | Qualidade | Online? |
|---|---|---|---|---|
| faber | FABER | Piper ONNX | ★★★★ | Não |
| cadu | CADU | Piper ONNX | ★★★★ | Não |
| jeff | JEFF | Piper ONNX | ★★★★ | Não |
| edresson | EDRESSON | Piper ONNX | ★★★ | Não |
| jarvis | JARVIS | edge-tts | ★★★★★ | Sim |

**Por que Piper?** É o único TTS PT-BR offline com <1s de latência em CPU. Alternativas testadas e descartadas:
- Kokoro: sem suporte PT-BR, falha no Python 3.14
- Chatterbox: 158 segundos para 5s de áudio (sem GPU = inutilizável)
- XTTS: ~20s por frase (muito lento)

### STT — Speech to Text (você fala)

**Dois modos disponíveis:**

**Modo 1 — Web Speech API (padrão):**
```
Chrome/Edge → Web Speech API Google → transcrição em PT-BR
✓ Simples, funciona bem
✗ Requer internet
✗ Chrome fecha a sessão após silêncio de ~7s
```

**Modo 2 — Whisper (offline, quando disponível):**
```
Python subprocess → openai-whisper → transcrição local
✓ Offline completo
✓ Mais preciso
✗ ~2-5s de latência
```

**Fluxo do microfone (chat de texto):**
```
Clica no 🎙
    ↓
SpeechRecognition.start()
    ↓ (você fala)
onresult → texto aparece no input
    ↓ (Chrome detecta silêncio)
onend → texto permanece no input
    ↓
⚠ NÃO ENVIA AUTOMATICAMENTE
    ↓
Você pressiona Enter quando quiser
```

**Por que não auto-enviar?** Porque o Chrome para a gravação quando detecta silêncio de ~1 segundo — sem querer, cortando sua fala no meio. O Enter manual dá controle total a você.

---

## 8. SISTEMA DE TOOLS (FERRAMENTAS)

**Arquivo:** `src/tools/`

Tools são funções que o Samuel pode executar. O LLM decide quais chamar baseado na sua mensagem.

```
┌─────────────────────────────────────────────────────────────┐
│                    TIPOS DE TOOLS                           │
│                                                             │
│  NATIVAS (sempre disponíveis)                               │
│  ├── browser_open      → abre URL no Chrome                 │
│  ├── browser_search    → pesquisa no Google                 │
│  ├── browser_control   → controla aba atual (scroll, click) │
│  ├── system_app_open   → abre qualquer aplicativo           │
│  ├── system_info       → CPU, RAM, processos                │
│  ├── file_io           → ler/escrever arquivos              │
│  ├── memory_op         → salvar/buscar na memória           │
│  ├── memory_search     → busca semântica nas conversas      │
│  ├── skill_create      → cria uma nova skill                │
│  ├── skill_list        → lista skills disponíveis           │
│  ├── skill_remove      → remove uma skill                   │
│  ├── python_skill      → executa script Python              │
│  ├── web_search        → busca na web                       │
│  └── gerar_imagem      → gera imagem via API                │
│                                                             │
│  DO USUÁRIO (criadas por você ou pelo Samuel)               │
│  ├── abre_bloco_de_notas.js                                 │
│  ├── open_odysseus.js                                       │
│  ├── open_screen_recorder.js                                │
│  └── ... (você pode criar quantas quiser)                   │
└─────────────────────────────────────────────────────────────┘
```

**Como uma tool é definida:**
```javascript
// Exemplo: src/tools/native/browser_open.js
export default {
  name: 'browser_open',
  description: 'Abre uma URL no navegador padrão',
  parameters: {
    type: 'object',
    properties: {
      url: { type: 'string', description: 'URL para abrir' }
    },
    required: ['url']
  },
  execute: async ({ url }) => {
    await exec(`start "" "${url}"`);
    return { success: true, message: `Abrindo ${url}` };
  }
};
```

**Como o LLM chama uma tool:**
```
Você diz: "abre o youtube"
LLM planeja: { tool_calls: [{ name: "browser_open", args: { url: "https://youtube.com" } }] }
execution.js: chama browser_open({ url: "https://youtube.com" })
Resultado: YouTube abre no Chrome
```

**Tool Healer (auto-reparo):**
**Arquivo:** `src/tools/healer.js`
Quando uma tool falha, o Healer tenta diagnosticar o problema e sugerir correção automaticamente.

---

## 9. FRONTEND — INTERFACE WEB

**Arquivos:** `public/index.html`, `public/app.js`, `public/style.css`, `public/voice-mode.js`

```
┌─────────────────────────────────────────────────────────────┐
│                   INTERFACE WEB                             │
│                                                             │
│  ┌──────────────────────────────────────────────────────┐   │
│  │  SAMUEL.AI              ● ONLINE          GROQ       │   │
│  │  COGNITIVE OS v1.0                                   │   │
│  └──────────────────────────────────────────────────────┘   │
│                                                             │
│  ┌──────────────────────────────────────────────────────┐   │
│  │  [ SAMUEL ] 21:30                                    │   │
│  │  Olá senhor. Sistema inicializado.                   │   │
│  │                                                      │   │
│  │                          [ VOCÊ ] 21:31              │   │
│  │  abre o spotify                                      │   │
│  └──────────────────────────────────────────────────────┘   │
│                                                             │
│  ┌──────────────────────────────────────────────────────┐   │
│  │  ⚙  Digite ou clique em 🎙 para falar...  🎙  👁  ↩ │   │
│  └──────────────────────────────────────────────────────┘   │
│                                                             │
│  Ícones da barra inferior:                                  │
│  ⚙  = Configurações (voz, persona, calibrar mic)           │
│  🎙 = Ativar microfone (STT)                               │
│  👁 = Abrir Voice Mode (bolinha 3D imersiva)               │
│  ↩  = Novo chat                                            │
└─────────────────────────────────────────────────────────────┘
```

**Comunicação Browser ↔ Servidor:**
```
Browser ──WebSocket──► server.js
         mensagem JSON:
         { type: 'message', text: '...', voice: 'faber', sessionId: '...' }

server.js ──WebSocket──► Browser
           respostas:
           { type: 'stream_token', token: '...' }  ← texto chegando
           { type: 'response', message: '...' }    ← resposta completa
           { type: 'audio', data: '...base64...' } ← chunk de áudio
           { type: 'update', ... }                 ← atualizações diversas
```

**Voice Mode (bolinha 3D):**
- Renderizado com **Three.js** + **GLTFLoader**
- Modelo 3D: `color_orb.glb`
- 4 estados com cores e animações diferentes:
  ```
  idle      → azul  (#00c8ff) — aguardando
  listening → verde (#00ff9d) — ouvindo você
  thinking  → roxo  (#a855f7) — processando
  speaking  → laranja (#ff7a00) — falando
  ```
- O orb "pulsa" com o volume do áudio em tempo real (Web Audio API AnalyserNode)

---

## 10. MÓDULO DE APRENDIZADO

**Arquivo:** `src/learning/index.js`

O Samuel aprende com o uso ao longo do tempo, sem precisar de treinamento explícito.

**O que ele rastreia:**
```
usage_events (SQLite):
├── tool_used      → qual tool foi usada, quando
├── stage_timing   → quanto cada estágio demorou
├── pipeline_run   → duração total, emoção detectada
└── error          → qual estágio falhou e por quê
```

**Insights gerados automaticamente:**
```
"Você costuma usar o browser_search às 14h (horário mais frequente)"
"A skill open_spotify foi usada 47 vezes este mês"
"O estágio planGeneration está demorando em média 2.3s"
```

**Detecção de padrões repetitivos:**
Se você faz a mesma sequência de tools 3+ vezes, o Samuel sugere criar uma skill automática:
```
Samuel: "Notei que você usa 'browser_open + browser_search' 5x.
         Quer que eu crie uma skill automática para isso?"
```

**Reflexão cognitiva:**
**Arquivo:** `src/pipeline/reflect.js`
Após cada conversa, um processo roda em background e extrai fatos permanentes:
```javascript
// Em background, sem bloquear a resposta:
triggerReflection(userMessage, finalResponse);
// → chama LLM levemente para extrair fatos
// → facts.set("nome", "Victor") se não souber ainda
// → facts.set("projeto_principal", "Samuel AI")
```

---

## 11. ESTRUTURA DE ARQUIVOS

```
jarvis samuel/
└── samuel-ai/
    ├── .env                     ← Configurações e API keys
    ├── start.bat                ← Inicia o servidor
    ├── package.json             ← Dependências Node.js
    │
    ├── src/                     ← Código do servidor
    │   ├── server.js            ← Ponto de entrada principal
    │   │
    │   ├── pipeline/            ← Os 10 estágios cognitivos
    │   │   ├── index.js         ← Orquestrador
    │   │   ├── emotionDetect.js ← Estágio 1
    │   │   ├── arbiter.js       ← Estágio 2 (simples vs complexo)
    │   │   ├── reflex.js        ← Estágio 3 (respostas sem LLM)
    │   │   ├── responseCache.js ← Estágio 4 (cache)
    │   │   ├── skillFastPath.js ← Estágio 5 (atalho de skill)
    │   │   ├── planGeneration.js← Estágio 6 (LLM principal)
    │   │   ├── selfCritique.js  ← Estágio 7
    │   │   ├── approvalGate.js  ← Estágio 8
    │   │   ├── execution.js     ← Estágio 9
    │   │   ├── finalize.js      ← Estágio 10
    │   │   ├── reflect.js       ← Aprendizado de fatos
    │   │   └── summarize.js     ← Resumo de contexto longo
    │   │
    │   ├── llm/
    │   │   └── router.js        ← Roteador de LLMs com fallback
    │   │
    │   ├── memory/
    │   │   ├── index.js         ← SQLite (facts, history, settings)
    │   │   ├── embeddings.js    ← Vetores @xenova/transformers
    │   │   └── semantic.js      ← ChromaDB (busca semântica)
    │   │
    │   ├── tts/
    │   │   ├── index.js         ← Gerador de áudio (Node.js)
    │   │   ├── tts_generate.py  ← Piper + edge-tts (Python)
    │   │   └── tts_daemon.py    ← Daemon persistente (edge-tts)
    │   │
    │   ├── tools/
    │   │   ├── loader.js        ← Carrega todas as tools
    │   │   ├── executor.js      ← Executa tools
    │   │   ├── healer.js        ← Auto-reparo de tools
    │   │   ├── native/          ← Tools que vêm com o sistema
    │   │   └── user-tools/      ← Tools que você criou
    │   │
    │   ├── voice/
    │   │   └── wakeword_manager.js ← Detecta "Samuel" (wake word)
    │   │
    │   ├── learning/
    │   │   └── index.js         ← Rastreamento e insights
    │   │
    │   ├── personas/
    │   │   └── index.js         ← Gerencia personalidades
    │   │
    │   ├── monitor/
    │   │   └── logger.js        ← Sistema de logs coloridos
    │   │
    │   ├── proactive/
    │   │   └── scheduler.js     ← Tarefas proativas (agendamentos)
    │   │
    │   └── utils/
    │       ├── env.js           ← Parser do .env (trata comentários inline)
    │       └── cert.js          ← Certificado HTTPS auto-assinado
    │
    ├── public/                  ← Frontend (browser)
    │   ├── index.html           ← Página principal
    │   ├── app.js               ← Lógica do chat, STT, áudio
    │   ├── style.css            ← Visual dark mode cyberpunk
    │   └── voice-mode.js        ← Bolinha 3D (Three.js)
    │
    ├── data/                    ← Dados persistentes
    │   ├── samuel.db            ← Banco SQLite (memória)
    │   ├── piper/               ← Modelos de voz PT-BR
    │   │   ├── pt_BR-faber-medium.onnx
    │   │   ├── pt_BR-cadu-medium.onnx
    │   │   ├── pt_BR-jeff-medium.onnx
    │   │   └── pt_BR-edresson-low.onnx
    │   └── tts/                 ← Cache temporário de áudios gerados
    │
    └── assets/
        └── models/
            └── color_orb.glb    ← Modelo 3D da bolinha
```

---

## 12. STACK TECNOLÓGICO COMPLETO

### Backend (Node.js)
| Tecnologia | Versão | Para que serve |
|---|---|---|
| Node.js | 20+ | Runtime principal |
| sql.js | latest | SQLite via WebAssembly (sem binários nativos) |
| @xenova/transformers | 2.17.2 | Embeddings locais (modelo MiniLM) |
| ws | latest | WebSocket servidor |
| node-fetch | latest | Chamadas HTTP para APIs de LLM |

### Python (subprocessos)
| Tecnologia | Para que serve |
|---|---|
| piper-tts | TTS PT-BR offline (<1s em CPU) |
| edge-tts | TTS online (Microsoft Antonio Neural) |
| openai-whisper | STT offline (quando disponível) |
| openwakeword | Detecção de wake word "Samuel" |
| sounddevice | Captura de microfone (Python) |

### Frontend (Browser)
| Tecnologia | Para que serve |
|---|---|
| Three.js r128 | Renderização 3D da bolinha |
| GLTFLoader | Carrega o modelo .glb |
| Web Speech API | STT nativo do Chrome |
| Web Audio API | Análise de volume em tempo real |
| WebSocket API | Comunicação em tempo real |

### Provedores de LLM
| Provider | Modelos | Tipo |
|---|---|---|
| Groq | llama-3.1-8b / llama-3.3-70b | Cloud grátis |
| Gemini | gemini-2.5-flash / pro | Cloud pago |
| OpenRouter | 28+ modelos free | Cloud grátis |
| Mistral | mistral-small | Cloud grátis |
| HuggingFace | llama-3.1-70b | Cloud grátis |
| Odysseus | seus modelos locais | Local |
| Ollama | qwen2.5:7b | Local offline |

---

## 13. HISTÓRICO DE DECISÕES DE DESENVOLVIMENTO

### Por que Node.js e não Python para o servidor?
Node.js é melhor para I/O assíncrono (WebSocket + múltiplas chamadas de API simultâneas). Python foi mantido apenas para TTS e STT onde as bibliotecas nativas são Python.

### Por que sql.js e não melhor-sqlite3?
`better-sqlite3` requer compilação de binários nativos — quebra em diferentes versões do Node. `sql.js` é WebAssembly puro, funciona em qualquer ambiente sem compilação.

### Por que Piper TTS?
Único TTS PT-BR com qualidade aceitável que roda offline em <1 segundo no CPU. Testamos:
- **Kokoro**: sem PT-BR nativo, falha no Python 3.14 (sem wheel)
- **Chatterbox**: 158 segundos para 5s de áudio sem GPU — inutilizável
- **XTTS**: ~20s por frase — muito lento para conversa
- **Piper**: ~0.7s — perfeito ✓

### Por que TTS em chunks?
Antes: servidor gerava áudio da resposta inteira antes de enviar → usuário esperava 10-15s para ouvir qualquer coisa. Com chunks: primeiro chunk chega em ~1s, os demais chegam em sequência. A frase começa antes do servidor terminar de processar toda a resposta.

### Por que Web Speech API e não Whisper por padrão?
Whisper requer ~2-5s de latência mesmo no modelo "small". Web Speech API retorna em tempo real. Para conversa natural, tempo real ganha. Whisper fica como opção quando offline.

### Por que continuous=false no SpeechRecognition?
`continuous=true` parece melhor mas tem problemas sérios no Chrome: a instância fica presa, não pode ser reiniciada com `.start()` (precisa criar nova instância), dispara erros duplicados. Solução atual: `continuous=false` + reinício manual de instância = mais estável.

### Por que execFile em vez de exec para chamar Python?
`exec()` usa o `cmd.exe` do Windows como intermediário. O `cmd.exe` corrompe caracteres especiais como `{}` e `"` em argumentos — o JSON que passa para o Python vem com lixo. `execFile()` chama o Python diretamente, sem shell intermediário, sem corrupção.

---

## 14. COMO ESTUDAR O CÓDIGO

### Ordem recomendada de leitura:

**Semana 1 — Fundação:**
1. `src/utils/env.js` — Como as configurações são carregadas
2. `src/server.js` — O ponto de entrada (foco nas linhas 1-100 e no handler WebSocket)
3. `src/pipeline/index.js` — O orquestrador que conecta tudo

**Semana 2 — Cognição:**
4. `src/pipeline/arbiter.js` — Como o sistema decide o que fazer
5. `src/pipeline/planGeneration.js` — Como o prompt para o LLM é montado
6. `src/llm/router.js` — Como o roteador de modelos funciona

**Semana 3 — Memória:**
7. `src/memory/index.js` — SQLite e tabelas
8. `src/memory/embeddings.js` — O que são vetores e coseno
9. `src/memory/semantic.js` — ChromaDB e busca por significado

**Semana 4 — Voz e Interface:**
10. `src/tts/index.js` — Geração de áudio
11. `public/app.js` — Frontend (foco no WebSocket e audioQueue)
12. `public/voice-mode.js` — Three.js e estados visuais

### Perguntas para se fazer ao ler cada arquivo:
- **O que entra?** (parâmetros, contexto, estado)
- **O que sai?** (retorno, efeitos colaterais)
- **Quando falha?** (casos de erro, fallbacks)
- **Quem chama isso?** (grep pelo nome da função)

### Experimentos práticos:
```bash
# Ver o pipeline em ação (log detalhado)
# Cada estágio aparece com timing no terminal

# Testar uma tool manualmente:
# Abra o Node.js REPL
node
> import { loadTools } from './src/tools/loader.js'
> const tools = await loadTools()
> console.log(tools.map(t => t.name))

# Ver o banco SQLite:
# Instale: https://sqlitebrowser.org/
# Abra: data/samuel.db
# Tabelas: facts, history, user_settings, usage_events
```

---

## RESUMO EXECUTIVO

```
VOCÊ FALA
   ↓
Chrome (Web Speech API) → texto
   ↓
WebSocket → server.js
   ↓
Pipeline 10 estágios:
  ① Detecta emoção
  ② Decide complexidade (regex + embeddings)
  ③ Responde sem LLM se possível (reflexo)
  ④ Verifica cache semântico
  ⑤ Tenta skill direta
  ⑥ Chama LLM (Gemini/Groq/OpenRouter/...) com persona + memória
  ⑦ Critica a própria resposta
  ⑧ Pede confirmação se necessário
  ⑨ Executa ferramentas (abre app, faz busca, etc.)
  ⑩ Finaliza resposta
   ↓
Resposta → texto no chat + áudio em chunks (Piper ONNX)
   ↓
Em background:
  • Salva na memória (SQLite + ChromaDB)
  • Aprende fatos novos (reflect.js)
  • Rastreia padrões de uso (learning)
```

**O Samuel é um agente cognitivo completo, não apenas um chatbot.**
Cada componente foi escolhido para funcionar offline, no seu hardware, com latência mínima e sem depender de serviços externos para funcionar.

---

## 15. NOVAS INTEGRACOES (2026-09-17)

### 15.1 Proxy para Uncensored AI

O Samuel AI agora suporta integracao com [https://uncensored.com/ai](https://uncensored.com/ai) atraves de um proxy local.

**Arquitetura:**
```
Samuel AI → Proxy Local (porta 3000) → Uncensored AI (JWT autenticado)
```

**Componentes:**
- `src/proxy/uncensored_ai_proxy.js` - Servidor proxy Express.js
- `src/proxy/start_uncensored_proxy.bat` - Script de inicializacao
- `src/tools/native/uncensored_ai.js` - Tool para interagir com o proxy
- `docs/proxy/UNCENSORED_AI_PROXY_GUIDE.md` - Documentacao completa

**Funcionalidades:**
- Autenticacao automatica via JWT
- Validacao de token e expiracao
- Roteamento de requisicoes para a API do Uncensored AI
- Suporte a chat, completacao e stream
- Filtragem de modelos por tipo

**Como usar:**
1. Configure o token JWT no .env
2. Inicie o proxy: `node src/proxy/uncensored_ai_proxy.js`
3. Use a tool `uncensored_ai` no Samuel AI

**Exemplo:**
```javascript
await toolExecutor.execute({
  name: 'uncensored_ai',
  params: { action: 'chat', messages: [{ role: 'user', content: 'Fale livremente' }] }
});
```

### 15.2 YouTube Automation Agent

Integracao completa com [YouTube Automation Agent](https://github.com/darkzOGx/youtube-automation-agent).

**Tools:**
- `youtube_agent_install` - Instalacao e configuracao
- `youtube_agent_manage` - Gerenciamento de videos
- `youtube_agent_analytics` - Analise de desempenho

**Funcionalidades:** Criar videos, gerar conteudo, analisar metricas, agendar publicacoes.

### 15.3 Novos Servicos

- **PrimeIntellect AI Agent** (`prime_agent.js`)
- **DeepSeek Harness** (`deepseek_harness.js`)
- **Firecrawl Anydoc** (`anydoc.js`)
- **Archify** (`archify.js`)

### 15.4 Templates de Prompts

**Arquivo:** `docs/prompts/PROMPT_TEMPLATES.md`

Templates organizados para Samuel AI, CLI, Web e todos os novos servicos.

---

*Guia atualizado em 17/09/2026 — Samuel AI v1.1*
*Para atualizar: peça ao Samuel "atualize o guia do projeto"*
