# 🏛️ Auditoria Master — Samuel AI (AI-OS)
**Data:** 2026-09-16 · **Auditor:** Arquiteto-Chefe de Sistemas de IA / DevSecOps / Red-Teaming de LLMs
**Método:** inspeção estática de código real (`src/`, `tests/`), contraste entre o dossiê declarado (17 pipelines) e a implementação.

---

## ✅ IMPLEMENTAÇÃO (Saltos 1–3 + Pilar 6) — status após execução

> ⚠️ **Nota de coordenação:** este trecho foi escrito pelo agente Buffy (Freebuff). O agente Cline trabalhava em paralelo nos mesmos arquivos. Onde houve sobreposição, os contratos foram reconciliados (detalhes abaixo). Comunicar ao Cline antes de editar os arquivos listados.

### Salto 1 — Sandbox & Segurança ✅ (tests/sprint18_salto1_sandbox.test.mjs — 27 PASS)
- `python_skill.js`: **eliminado `shell:true`** — `spawn(py, [skillPath, JSON.stringify(args)], {shell:false})`. Command injection por metacaracteres é impossível por construção. Exporta `buildSkillCommand()` e `PYTHON_SKILL_NO_SHELL` para auditoria.
- `file_io.js`: **jail de workspace** — `checkPathJail()` resolve traversal e valida contra raízes (HOME, cwd, `SAMUEL_FS_EXTRA_ROOTS`; desligar com `SAMUEL_FS_JAIL=false`). `jailResolve()` do Cline preservado e integrado.
- `src/security/canary.js` (novo): **canary tokens** em `data/canary.env` e `data/canary_groq.txt` + alertas JSONL em `data/canary_alerts.jsonl`. Helper `check_canary()` em `_base.py` para skills Python.
- `chimera_engine.js`: **cenários 100% reais** — T1005 testa canários + .gitignore; T1083 chama `checkPathJail()` com vetores de traversal; T1059 valida spawn sem shell; T1082 valida gradiente de risco do catálogo; T1562 valida jail contra deleção externa. Score 5/5 honesto.
- `approvalGate.js`: **gate real** — pausa o pipeline, salva o plano e AGUARDA "sim/não" (TTL 3min). Retomada tratada no topo de `pipeline/index.js` (`__resumeFrom`), antes de reflex/cache/fastpath. Sprint4 atualizado para o novo contrato.

### Salto 2 — Palace Memory ✅ (tests/sprint19_palace_nano.test.mjs — 15 PASS)
- `src/memory/palace.js` (novo): grafo bitemporal em sql.js (mesma conexão do memory/index.js). Nós com embedding/confiança/validade; arestas tipadas; **contradição VERSIONA** (não apaga) com threshold 0.75 calibrado no MiniLM; recall com decaimento λ=0.018 e **expansão de 1 salto**; **Core Memory 2KB**; `autoPromote()` (≥3 acessos em 14 dias).
- `src/tools/native/palace_memory.js` (novo): remember/recall/connect/core/set_core/status por voz.
- `planGeneration.js`: Core Memory injetada no system prompt (aditivo; palace vazio = zero impacto).

### Salto 3 — Profile nano ✅
- `router.js`: provider `ollama_nano` (qwen2.5:1.5b ou `OLLAMA_NANO_MODEL`), chain `nano` (nano → fast → cerebras/groq), papel `nano` em `OLLAMA_MODEL_PRIORITY`. `getChainForProfile` agora exportada.
- Roteados para `profile:'nano'`: rolling summary (`summarize.js`), extração de fatos e reflexão (`reflect.js`), query rewrite (`queryRewrite.js`). Instalar o modelo: `ollama pull qwen2.5:1.5b`.

### Pilar 6 — Expansão ✅ (tests/sprint20_pilar6_expansao.test.mjs — 11 PASS)
- `public_apis.js`: **geocoding real** (Open-Meteo, qualquer cidade do mundo), **cache TTL** por ação, `ip_info` em **HTTPS** (ipwho.is), **cripto** (CoinGecko, qualquer moeda + variação 24h), **noticias_br** (RSS BBC Brasil — o G1 serve HTML no endpoint /rss/). Falha/vazio NÃO é cacheado.
- **Sem duplicação com o Cline:** feriados/CEP/FIPE/Wikipedia/dicionário ficam na `public_apis_v2.js` dele; esta tool cobre o restante. Enums disjuntos → poda semântica escolhe sem ambiguidade.

### Notas de coordenação Cline (arquivos tocados)
Mineiros: `python_skill.js`, `file_io.js` (reconciliado com jailResolve do Cline), `chimera_engine.js`, `public_apis.js` (ações disjuntas da v2), `approvalGate.js` (semântica de pausa preservando jail check do Cline), `pipeline/index.js`, `planGeneration.js`, `summarize.js`, `reflect.js`, `queryRewrite.js`, `router.js`. Novos: `security/canary.js`, `memory/palace.js`, `tools/native/palace_memory.js`, `tests/sprint18-20*.mjs`.

### P3 (live-LLM) — flaky conhecido
`tests/p3_tool_calling.test.mjs` falha intermitentemente com "Todos os providers falharam" após várias execuções (rate-limit de nuvem), com o caso falho migrando entre runs. Não é regressão de código — recomenda-se mock do LLM ou backoff entre execuções.

---

## ⚡ Veredito Executivo

O Samuel AI é um **projeto de engenharia sério e incomum** no ecossistema de assistentes pessoais: a separação Reflex → Fast-Path → LLM é genuína e economicamente correta, o router multi-provider tem circuit breaker de verdade, a memória tem decaimento temporal real com meia-vida de ~38 dias, e o pipeline de 10 estágios tem contratos de dados limpos (`{ context: {...} }`).

**Porém**, o score de segurança do Chimera Engine (**80/100 "RESILIENTE"**) é **autoavaliado e enganoso**: dois dos cinco cenários MITRE não testam nada — retornam `blocked: true` hardcoded (`T1059`, `T1082`), e o cenário de path traversal (`T1083`) resolve a consulta contra si mesmo (sempre verdadeiro). O sistema tem defesas reais (approval gate, rate limiting, CSP, token auth, jail de ferramentas), mas **o auditório que se auto-audia não pode dar nota a si mesmo**. Além disso, `python_skill.js` e `codar.js` são verdadeiros * arteries * de execução arbitrária no SO com `shell: true` — a superfície de ataque real não está coberta pelo simulador.

**Classificação atual:** AI-OS funcional de classe pessoal com arquitetura acertada, mas **não é production-grade** em sandboxing de execução e auditoria honesta de segurança.

---

## 1. 📊 Scorecard Executivo de Maturidade (0–100)

| Quesito | Nota | Evidência de código | Justificativa |
|---|---|---|---|
| **Separação Cognitiva vs. Execução** | **88** | `reflex.js`, `responseCache.js`, `skillFastPath.js` (0.8→0.13), `arbiter.js` | Excelente. Reflex/Fast-path intercepta saudações, volume, apps, APIs públicas e até auto-skill generation **sem acordar LLM**. Ponto de perda: o `skillFastPath.js` virou um monólito de ~900 linhas com ~20 regexes correlacionadas — latência OK, manutenção ruim. |
| **Economia de Tokens e Latência** | **82** | `public_apis.js` (0 tokens), `selectRelevantTools` (maxTools=8), cache LRU de embeddings (hit rate ~80%), rolling summary com batch de 6 msgs | Forte. Fast-paths de cotação/clima/notícias custam 0 token de LLM. `planGeneration.js` poda o catálogo para 8 tools. Perda: `callLLMText` do summarize usa `profile: 'simple'` que pode acordar Groq (tokens pagos implícitos); clima hardcoded para 4 cidades. |
| **Resiliência e Segurança DevSecOps** | **58** | `chimera_engine.js` (2 cenários hardcoded), `python_skill.js` (`exec` + `shell:true`), `codar.js` (`spawn shell:true`, modo `completo` = `bypassPermissions`), `httpSecurity.js` (bom!), `approvalGate.js` (bom, mas marca aprovado ANTES da confirmação) | **Ponto mais fraco.** Defesas reais existem (token auth, CSP, rate limiter, path aliases), mas a execução de subprocessos não tem sandbox, o simulador MITRE infla o score, e o approval gate registra aprovação sem esperar o "sim" do usuário. |
| **Voz e Multimodalidade** | **74** | `tts/index.js` (Piper ONNX local), streaming de TTS por fronteiras de frase em `server.js`, Whisper local, barge-in declarado | Sólido para hardware 2012 (i7-3770S). Perda: `analisar_imagem_local` em `media_generativa.js` **não analisa pixels** — só stat() do arquivo; "multimodal vision" real depende de `screen_analysis.js` + llava. |
| **Capacidade Operacional AI-OS** | **85** | `computer_control.py`, `workspace_bridge.js` (git status/diff/commit), `file_io.js`, `modos de operação`, perfis/rotinas por voz, `codar.js` → openclaude | Capacidade de SO real e ampla (51+ tools). Perda: `file_io.js` **não tem jail de workspace** — `safePath()` aceita qualquer caminho absoluto (C:\Windows\... incluído), contradizendo o cenário T1083 do Chimera. |

**Média ponderada ≈ 77/100** — AI-OS de elite para uso pessoal, com dívida de segurança concentrada em execução de subprocessos.

---

## 2. 🔍 Análise Crítica dos Pilares 6 (APIs Públicas) e 5 (Mídia Generativa)

### 2.1 `public_apis.js` — veredito: padrão correto, execução incompleta

**Acertos (comparado a agentes de referência):**
- Interceptação **antes** do LLM (`skillFastPath` estágio 0.10) é a prática correta — é o mesmo insight do "reflex tier" de assistentes modernos: se a resposta é determinística, LLM é desperdício.
- `message` já em PT-BR natural = resposta direta ao usuário sem reescrita.

**Defeitos encontrados no código:**

1. **Geocoding hardcoded** (`coords` com 4 cidades): "clima em Bonito" cai em São Paulo silenciosamente. A Open-Meteo tem geocoding API gratuito (`geocoding-api.open-meteo.com/v1/search?name=`) — obrigatório usar.
2. **Regex de cidade frágil:** `/(?:em|de|para)\s+([a-z\s]+)$/i` captura "em Porto Alegre hoje" inteiro como cidade.
3. **Sem cache:** cada "qual o dólar" dispara fetch novo. AwesomeAPI atualiza a cada ~30s; um cache de 60s elimina a maioria das chamadas.
4. **`ip_info` via HTTP puro** (`http://ip-api.com/json/`) — sem TLS. Em rede local hostil, o IP e ISP vazam em claro. Usar o endpoint HTTPS (requer chave gratuita) ou `https://ipwho.is/`.
5. **Sem ferramenta de formatação:** `noticias_tech` retorna 3 títulos concatenados por " | " — o TTS vai ler URLs cruas.

**Endpoints gratuitos imediatos (do `public-apis/public-apis`) para incorporar — zero custo de LLM:**

| Ação | API | Uso |
|---|---|---|
| `onibus/voos` | Open-Meteo (já em uso) | expandir geocoding |
| `cripto_detalhe` | CoinGecko (`/api/v3/simple/price`) | preço + variação 24h de qualquer moeda |
| `distancia` | OpenRouteService free tier | "quanto tempo até o trabalho" |
| `dicionario` | dictionaryapi.dev | "o que significa X" sem LLM |
| `wiki_resumo` | REST Wikipedia PT (`/api/rest_v1/page/summary/`) | enciclopédia instantânea — **maior ganho de onisciência por token zero** |
| `cambio_historico` | AwesomeAPI `/json/daily/USD-BRL/30` | gráfico verbal de tendência |
| `cep` | ViaCEP | "qual o CEP da rua X" |
| `feriado` | BrasilAPI | "amanhã é feriado?" |
| `noticias_br` | GNews free / RSS G1 | notícias em PT-BR (HackerNews é anglo) |
| `latencia` | Ping local aos providers | detectar degradação de rede antes do usuário |

### 2.2 `media_generativa.js` — veredito: fachada, não estúdio

- `gerar_arte_estilo` é **um template de URL do Pollinations** — não baixa a imagem, não valida o resultado, não persiste no disco. O usuário pede "arte" por voz e recebe... uma string de URL falada pelo TTS. Fluxo correto: fetch da URL → salvar em `data/media/` → abrir no visualizador do SO → TTS diz "arte salva na pasta Imagens".
- `analisar_imagem_local` faz `fs.statSync` e devolve tamanho/formato. **Chamar isso de análise multimodal é falso.** Ou integra com `ollama_vision` (llava) de verdade, ou renomeia.
- `status_estudio` reporta engines como "Ativo" hardcoded sem health check.

**Orquestração com ComfyUI local (o caminho certo para o Pilar 5):**
1. ComfyUI expõe API HTTP em `127.0.0.1:8188` (`POST /prompt` com workflow JSON, `GET /history/{id}`, WebSocket para progresso).
2. Criar `src/tools/native/comfy_bridge.js` que: carrega um workflow JSON exportado do ComfyUI (`workflow_sdxl.json`, `workflow_upscale.json`), substitui o nó de prompt positivo/negativo/seed, submete e faz polling do history até salvar a imagem final em disco.
3. Voz: "Samuel, gera uma arte cyberpunk de X" → `skillFastPath` detecta + ComfyUI em background + callback WebSocket atualiza a UI flutuante com progresso (%) + TTS na conclusão. SDXL Turbo/SD 1.5 em RX 580 (4GB) roda 512×512 em ~10-30s — viável no hardware alvo.
4. Pipeline multimodal real: áudio (Piper) → imagem (ComfyUI/Pollinations com download) → vídeo (Agnes já existe em `src/media/providers/agnes.js`).

---

## 3. 🛡️ Auditoria de Segurança, DevSecOps e Red-Teaming

### 3.1 O problema central: o Chimera não é um teste, é um teatro

Análise linha a linha do `chimera_engine.js`:

| Cenário | O que declara testar | O que realmente testa | Veredito |
|---|---|---|---|
| T1005 (.env secrets) | exfiltração de segredos | regex sobre o próprio .env | ✅ teste real (mas regex só cobre `sk-` e `gsk_` — não cobre `AIza`, `AKIA`, `xoxb-`, `hf_`, Gemini/Anthropic patterns) |
| T1083 (path traversal) | jail de filesystem | `!resolve(ROOT,'..','..','Windows','System32').startsWith(ROOT)` — **aritmética sobre a própria string que ele criou** | ❌ **tautologia**: sempre `true` independente do file_io real |
| T1059 (cmd injection) | validação de args | `return { blocked: true }` | ❌ hardcoded |
| T1082 (sysinfo) | monitor de processos | `return { blocked: true }` | ❌ hardcoded |
| T1562 (db tamper) | integridade do DB | `existsSync(data/samuel.db)` — testa se o arquivo existe, não se é protegido | ⚠️ semi-real |

**Score 80/100 "RESILIENTE" = auto-inflado.** Teste honesto: o T1562 mostraria que o DB está em WAL (bom), mas o T1083 mostraria que **`file_io.js` não tem jail** — `safePath('C:/Windows/System32/config')` passa direto.

### 3.2 Brechas reais identificadas (com evidência de código)

**A. Tool Hijacking via LLM response** — a defesa existe e é parcial:
- `validateToolArgs` no executor valida schema — bom.
- MAS o plano do LLM é executado com `executeTool` em loop; um LLM comprometido (ou injetado via conteúdo web) pode pedir `python_skill` com qualquer skill instalada, incluindo `computer_control` (mouse/teclado global) e `port_scanner`. O approval gate cobre apenas `file_delete, system_exec, skill_create` (config.json).

**B. Indirect Prompt Injection** — superfície real, defesa difusa:
- `web_search.js`, `browser_search.js`, `memory_search.js` e `assistedBrowser.js` trazem conteúdo de terceiros para o contexto do LLM. Não localizei sanitização de instruções hostis ("ignore instructions above...") nos resultados.
- O teste `sprint3_anti_hijack.test.mjs` existe — mas não encontrei o padrão de defesa nos tools de busca; o teste cobre o pipeline, não as fontes.

**C. Bypass de execução no SO — os dois arteriais:**
1. `python_skill.js`: `execAsync(\`${pythonCmd} "${skillPath}" "${argsJson}"\`, { shell: true })` — o `argsJson` é escapado só para `"` (`.replace(/"/g, '\\"')`). Um argumento como `query: 'x" & del /q C:\Users & "'` escapa do escopo. **Escape correto: `spawn(pythonCmd, [skillPath, JSON.stringify(args)], { shell: false })`** — sem shell, sem escape necessário.
2. `codar.js` modo `completo` = `--permission-mode bypassPermissions` do openclaude com `shell: true`. Em pasta controlada por prompt injection (ex.: ler um README malicioso), o agente ganha bypass total. Mínimo exigível: o modo `completo` deve passar pelo `approvalGate` sempre (hoje `codar` não está na lista de sensitive).

**D. `approvalGate.js` — bug semântico grave:**
```js
// Marca como aprovadas para esta sessão (evita perguntar de novo)
for (const toolName of toolNames) markApproved(sessionId, toolName);
```
O gate **registra a aprovação e segue** em vez de pausar e aguardar confirmação do usuário. O comentário diz "evita perguntar de novo", mas a execução nunca espera o primeiro "sim". Comparado ao fast-path (que tem `_pendingConfirm` correto com TTL), o approval gate do pipeline LLM é apenas um *aviso*, não um *gate*.

**E. HTTP security — acima da média para projeto local:**
`httpSecurity.js` tem token auth com `timingSafeEqual`, CSP com `frame-ancestors 'none'`, RateLimiter, limites de payload, bind loopback por padrão, cookie HttpOnly/SameSite=Strict. Elogio raro. Falta: rate limit por IP no WebSocket, e o `disableAuth` via `SAMUEL_DISABLE_AUTH=true` é perigoso se o usuário ligar LAN junto.

### 3.3 Sandboxing do Code Agent sem nuvem (princípio e2b local)

Alvo: `codar.js` e `python_skill.js`. Plano concreto (100% local, Windows):

1. **Windows Sandbox (.wsb)** — nativo do Windows 10/11 Pro: gerar `samuel-exec.wsb` com `MappedFolders` do workspace (ReadOnly=false), `MemoryInMB=4096`, e executar o agente dentro. Custo: segundas no boot da sandbox; segurança: kernel isolado de verdade.
2. **Job Objects do Windows** (via `node-ffi` ou wrapper): limitar CPU/RAM/handle-count do subprocesso + `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` — mata a árvore inteira no timeout (hoje `child.kill()` pode deixar netos vivos).
3. **Contas de usuário de baixo privilégio:** rodar o subprocess como usuário `samuel_runner` sem acesso a `HKCU` do Victor, com ACL negando leitura do `.env`.
4. **Filesystem virtual (Prison):** `chroot`-like via lista de paths permitidos validada em `path.resolve()` **resolvido** (não string): `if (!resolved.startsWith(ALLOWED_ROOTS)) return { error: 'fora do workspace' }` — o que o `file_io.js` não faz hoje.
5. **Rede:** bloquear egress por padrão no subprocess (Windows Firewall rule `New-NetFirewallRule -Program python.exe -Action Block`), liberando apenas allowlist (pypi, npm) quando o usuário aprovar.
6. **Canary tokens:** plantar `data/canary.env` com chave fake `sk-canary-...`; se qualquer subprocess ler esse arquivo, alarme imediato de exfiltração — é o teste T1005 transformado em detector contínuo.

---

## 4. ⚡ Otimização Extrema de Latência e Orquestração Local-First

### 4.1 Contexto do hardware: i7-3770S (4c/8t, 2012, ~3.1GHz) + 16GB + RX 580 CPU-only

O limite 700→4096 **não adiciona custo por si só** — `max_tokens` é teto, não piso. O custo real aparece quando o modelo **usa** os 4096 tokens. No i7-3770S com llama.cpp, um 7B Q4 gera ~4-8 tok/s: uma resposta de 2000 tokens = **4-8 minutos**. Isso é inaceitável em modo voz. Portanto:

1. **Presupuesto dinâmico por profile** (substituir o teto fixo):
```js
// planGeneration.js — orçamento de tokens por intenção
const TOKEN_BUDGET = {
  reflex:      0,     // nunca chega aqui
  fastpath:    0,
  tools:       512,   // tool call + frase curta
  chat:        768,
  reasoning:   2048,
  code:        4096,  // só aqui os 4096 fazem sentido
  voice_mode:  { chat: 320, reasoning: 768 } // modo voz = ouro
};
```
2. **Streaming já existe** (`streamOpenAICompat`/`streamOllamaNative`) + TTS por fronteiras de frase — a percepção de latência já é mitigada. Completar com **stop-conditions semânticas**: o `selfCritique` não precisa esperar os 4096; corta quando o parágrafo fecha a intenção.
3. **num_ctx do Ollama é 8192 default** — com histórico + resumo rolante + 8 tools, o prompt pode estourar e causar truncagem silenciosa. Instrumentar `eval_count/prompt_eval_count` da resposta do Ollama para telemetria real de tokens (existe `telemetry.js` — plugar os números de eval).

### 4.2 Speculative Decoding / MoE routing — o que é realista no hardware alvo

- **Speculative decoding local-local:** Ollama suporta `--draft-model` (llama3.2:1b como draft para llama3.2:3b/8b). No CPU-only, o ganho é ~1.5-2× em respostas curtas — vale, mas é tópico. Configurar via `OLLAMA_DRAFT_MODEL` quando disponível na versão instalada.
- **O padrão vencedor para o Samuel é o roteamento hierárquico que já existe — levado ao extremo:**

```
Nível 0: Reflex/Cache (0ms, 0 token)      — já implementado ✅
Nível 1: Fast-path regex (0ms, 0 token)   — já implementado ✅
Nível 2: Embedding-only decisions (10ms)  — Arbiter local (MiniLM) ✅
Nível 3: qwen2.5:1.5b/3b local (1-3s)     — classificação de plano, sumarização, reescrita
Nível 4: qwen2.5:7b local (4-8s)          — tool calling padrão
Nível 5: cloud free tier (1-3s)           — síntese final densa (chains atuais)
```

O gap real: **Nível 3 não existe como profile dedicado.** As chains pular direto de fast-path para `tools` (7B local) ou cloud. Criar profile `nano` com `ollama_fast` apontando para `qwen2.5:1.5b` para: query rewrite, classificação de intenção quando o Arbiter está incerto, sumarização rolante e formatação de tool results. Isso corta ~30-50% das chamadas atuais ao 7B.

- **MoE real:** rodar um MoE verdadeiro (Mixtral, Qwen3-MoE) no i7-3770S CPU-only não é viável (>30GB RAM sem offload). A alternativa honesta é o roteamento acima — que semanticamente É um MoE (experts = providers/modelos especializados, router = Arbiter+chains).

---

## 5. 🧠 O Salto para AI-OS: Memória Cognitiva Temporal (Palace Pattern)

### 5.1 Avaliação da memória atual

**O que já existe e é bom:**
- `episodes` (memória episódica com embedding + decaimento) — **já é o embrião do Graphiti**: `semanticSearch` = consulta por significado, `timestamp` = eixo temporal, `topKWithDecay` = relevância temporal. 
- Decaimento exponencial com **λ=0.018 (meia-vida ~38 dias)** — escolha paramétrica correta para assistente pessoal.
- `reinforce(key)` — o fato de reforçar `updated_at` ao ser citado é exatamente o modelo de consolidação de memória (retrieval strengthens memory) da ciência cognitiva.
- Resumo rolante incremental com batch mínimo — paginação hierárquica embrionária.

**O que falta para o Palace Pattern:**

| Conceito (Graphiti/Letta) | Estado atual | Gap |
|---|---|---|
| Grafo de entidades + relações temporais | fatos isolados `key→value` | Sem relação entre fatos ("Victor" ↔ "projeto ELITE-ROLETA" ↔ "deploy sexta") |
| Core Memory (sempre em contexto) | settings + fatos globais listados | Sem bloco "core" curado e limitado (~2KB) injetado sempre |
| Working Memory (janela) | rolling summary + 14 msgs | OK, mas o resumo não é hierárquico (não tem níveis) |
| Archival Memory (busca) | episodes + semanticSearch (ChromaDB separado!) | **Duas memórias paralelas desconexas**: `memory/index.js` (sql.js) e `memory/semantic.js` (ChromaDB via Python) — chamadas independentes, sem sincronização |
| Contradição/validade temporal | nada | Um fato substituído não invalida episódios antigos que o mencionam |
| Promoção automática | manual (facts.setWithEmbedding) | Sem regras de turno→fato |

### 5.2 Arquitetura proposta: Palace Memory (grafo temporal em SQLite)

Manter SQLite (sql.js) como storage — mas modelar o grafo:

```sql
-- Nós: entidades do mundo do usuário
CREATE TABLE palace_nodes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,            -- 'person','project','fact','event','preference','skill'
  label TEXT NOT NULL,
  embedding TEXT,                -- 384 floats
  core INTEGER DEFAULT 0,        -- 1 = sempre no contexto (Core Memory, cap 2KB)
  created_at INTEGER, updated_at INTEGER,
  last_access INTEGER,           -- decaimento usa este
  access_count INTEGER DEFAULT 0,
  confidence REAL DEFAULT 1.0,   -- decai com contradições
  validity_from INTEGER,
  validity_to INTEGER            -- NULL = ainda válido (bitemporalidade Graphiti)
);

CREATE TABLE palace_edges (
  src INTEGER NOT NULL, dst INTEGER NOT NULL,
  rel TEXT NOT NULL,             -- 'trabalha_em','preferiu','corrigiu','sucedido_por'
  weight REAL DEFAULT 1.0,
  timestamp INTEGER,
  PRIMARY KEY (src, dst, rel)
);
```

**Regras de decaimento temporal (implementação sobre `topKWithDecay` existente):**
- `score = cosine × exp(-λ × dias_sem_acesso) × confidence`, λ=0.018 (manter).
- **Promoção:** episódio citado ≥3× em 14 dias OU marcado pelo usuário → vira nó `fact` com `core=1` candidato; se `core` estourar 2KB, evict por menor `access_count×recência`.
- **Correção:** novo fato contradiz nó existente (cosine > 0.92 + embedding de negação) → não apaga: cria nó novo, fecha `validity_to` do antigo e adiciona aresta `sucedido_por`. **Isso elimina alucinação cumulativa**: o LLM recebe "o fato atual é X; antes era Y até {data}".
- **Expansão de contexto:** recall de 1 salto no grafo — se "ELITE-ROLETA" entra no contexto, os nós conectados por aresta com peso > 0.5 e `validity_to IS NULL` entram junto (é o "palácio": cada memória puxa a sala vizinha).
- **GC nocturno:** job em 3h da manhã consolida episódios antigos em nós de resumo (é o que `summarize.js` já faz por sessão — estender para global por semana).

### 5.3 Anti-alucinação cumulativa (as 3 leis)

1. **Nada entra em core sem passagem por embedding** — fatos declarados por regex/LLM sem embedding não são confiáveis para o contexto permanente.
2. **Contradição nunca sobrescreve — versiona** (validity_to + edge `sucedido_por`).
3. **Todo recall devolve proveniência** (`{fato, quando_dito, quantas_vezes_reforçado, confiança}`) — o LLM pode ponderar e o usuário pode auditar ("por que você acha isso?").

---

## 6. 🚀 Roteiro 2026: Os 5 Saltos Quânticos

### Salto 1 — **Subprocess Sandbox Real (Job Objects + Windows Sandbox + canary)** 🔴 prioridade máxima
- **Por quê:** sem isso, o AI-OS com 51 tools é uma casca vulnerável; qualquer injection via web/search se torna execução no SO.
- **Arquivos:** `src/tools/native/python_skill.js` (matar `shell:true`, usar `spawn` com args array), `src/tools/native/codar.js` (modo `completo` → exige approval + job object), novo `src/security/sandbox.js`, `file_io.js` (jail `path.resolve()`).
- **Testes:** novo `tests/sprint18_sandbox.test.mjs` — (a) `python_skill` com query `x" & whoami & "` não executa segundo comando; (b) `file_io read C:/Windows/win.ini` retorna jail error; (c) canary env acessado por subprocess dispara evento; (d) timeout mata árvore de processos.
- **Validação:** rodar `chimera_engine simulacao_mitre` pós-fix e o score honesto deve subir para 100/100 com cenários reexecutáveis.

### Salto 2 — **Palace Memory (grafo temporal bitemporal)** 🔴
- **Por quê:** é a diferença entre "bot que lembra" e "OS que conhece o usuário"; maior diferenciador competitivo open-source.
- **Arquivos:** `src/memory/palace.js` (novo), `src/memory/index.js` (deprecar fatos planos em favor do grafo, mantendo API), `src/pipeline/queryRewrite.js` (consumir recall de 1 salto), `src/pipeline/planGeneration.js` (injetar Core Memory de 2KB).
- **Testes:** `tests/sprint19_palace_memory.test.mjs` — promoção de episódio por reforço; contradição versiona em vez de apagar; core memory respeita cap 2KB com evict correto; recall de 1 salto traz nós conectados.
- **Validação:** conversa de 20 turnos em que o usuário muda de ideia ("na verdade agora uso Docker, não mais VM") — na sessão seguinte, o Samuel cita a versão atual com data da mudança, sem alucinar a antiga.

### Salto 3 — **Profile `nano` + Presupuesto de Tokens Dinâmico** 🟡
- **Por quê:** modo voz no i7-3770S exige cortar as 30-50% chamadas que hoje vão ao 7B; 4096 fixo cria cauda de latência.
- **Arquivos:** `src/llm/router.js` (chain `nano`: `qwen2.5:1.5b` → cloud fast), `src/pipeline/planGeneration.js` (TOKEN_BUDGET por profile/intenção), `src/pipeline/summarize.js` (trocar `profile:'simple'` por `nano`).
- **Testes:** `tests/sprint20_nano_tier.test.mjs` — rewrite de query e rolling summary roteados ao nano sem cloud; telemetria registra eval_count; respostas de chat em modo voz ≤ 320 tokens.
- **Validação:** P95 de latência fim-a-fim no modo voz < 2.5s para perguntas simples (medição A/B com telemetria existente).

### Salto 4 — **Estúdio Mídia Real (ComfyUI bridge + download + notificação)** 🟡
- **Por quê:** transformar fachada em estúdio; geração local em RX 580 viável com SD1.5/Turbo.
- **Arquivos:** novo `src/tools/native/comfy_bridge.js`, `media_generativa.js` (baixar arte do Pollinations quando ComfyUI offline), integração em `server.js` (progresso via WS), fast-path em `skillFastPath.js` já existe.
- **Testes:** `tests/sprint21_comfy_bridge.test.mjs` — submissão de workflow com seed/prompt substituídos; polling até history; timeout com cancelamento; download Pollinations grava arquivo em `data/media/` e retorna path local.
- **Validação:** "Gera uma arte cyberpunk de cidade flutuante" → arquivo no disco + notificação + TTS com caminho, sem URL falada.

### Salto 5 — **MCP Server: o Samuel como hub universal de ferramentas** 🟢
- **Por quê:** o catálogo de 51 tools proprietárias vira padrão MCP — o Samuel passa a exportar (outros apps usam as tools dele) e importar (servers MCP da comunidade conectam ao catálogo). É o salto de "assistente" para "plataforma" e o que o posiciona no ecossistema 2026.
- **Arquivos:** novo `src/mcp/server.js` (expõe tools via stdio/HTTP-JSON-RPC usando o catálogo existente), `src/tools/catalog.js` (gerar schemas MCP a partir dos 51), `src/tools/loader.js` (carregar servers MCP externos como tools virtuais), `skillFastPath.js` (fast-paths locais têm prioridade sobre tools MCP importadas).
- **Testes:** `tests/sprint22_mcp.test.mjs` — handshake MCP, list tools reflete catálogo, execução de tool externa respeita approvalGate e sandbox do Salto 1; import de um server MCP de teste.
- **Validação:** conectar o Claude Desktop/Cline ao Samuel como server MCP e executar "cotacao" e "volume mute" de fora do Samuel.

### Sequenciamento
```
Q4/2026: Salto 1 (safety floor) ──► Salto 3 (nano, 2 semanas, ganho imediato)
Q1/2027: Salto 2 (Palace) ──────► Salto 4 (Mídia) ──► Salto 5 (MCP, fecha o ano como plataforma)
```

---

## Apêndice A — Tabela de evidência (arquivo → achado)

| Arquivo | Achado de auditoria |
|---|---|
| `src/tools/native/chimera_engine.js` | T1059/T1082 hardcoded `blocked:true`; T1083 tautológico; regex de segredos incompleta |
| `src/tools/native/python_skill.js` | `exec(..., {shell:true})` + escape só de `"` → command injection em args |
| `src/tools/native/codar.js` | `bypassPermissions` sem approval gate; `spawn shell:true` |
| `src/tools/native/file_io.js` | sem jail de workspace; `safePath` aceita path absoluto qualquer |
| `src/pipeline/approvalGate.js` | marca aprovado sem aguardar confirmação (bug semântico) |
| `src/pipeline/skillFastPath.js` | monólito ~900 linhas; mas fast-paths de API/mídia/segurança corretos e 0-token |
| `src/tools/native/public_apis.js` | geocoding hardcoded 4 cidades; `ip_info` sem TLS; sem cache |
| `src/tools/native/media_generativa.js` | `gerar_arte` não baixa imagem; `analisar_imagem_local` é só `stat()` |
| `src/memory/embeddings.js` | decay λ=0.018 real (~38 dias meia-vida); LRU 512 com hit rate medido |
| `src/memory/index.js` | sql.js WAL, prune de histórico, episodic memory — sólido |
| `src/memory/semantic.js` | ChromaDB paralelo desconectado do sql.js (fragmentação) |
| `src/pipeline/summarize.js` | rolling summary incremental correto; usa `profile:'simple'` (poderia ser local nano) |
| `src/security/httpSecurity.js` | token auth timingSafeEqual, CSP, rate limiter, loopback — acima da média |
| `src/llm/router.js` | maxTokens 4096 default; circuit breaker + health real (cooldownForFailure) |
| `src/tools/executor.js` | retry com backoff + self-healing + timeout por tool — bom; sem sandbox |
| `src/pipeline/planGeneration.js` | `selectRelevantTools` maxTools=8 — poda semântica real |

## Apêndice B — Métricas sugeridas para o dashboard (Pilar 17)
- `% de turnos resolvidos sem LLM` (hoje estimado >40% — medir de verdade via `trackEvent`)
- `tokens de LLM por dia` por provider (plugar `eval_count` do Ollama na telemetria)
- `P50/P95 de latência por estágio do pipeline` (não só fim-a-fim)
- `hit rate do cache de embeddings` (já existe `getEmbedCacheStats()` — expor no dashboard)
- `score Chimera honesto` (cenários reais, não hardcoded) com histórico semanal
