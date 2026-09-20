# 🧟 Frankenstein Digital — Integrações airllm + free-claude-code + freellmapi + public-apis

> Os 4 repositórios costurados no Samuel AI, como eles se conectam entre si,
> e como ativar a ENV completa.

## O mapa do Frankenstein

```
                        ┌──────────────────────────────────────┐
                        │              SAMUEL AI               │
                        │        (router multi-provider)       │
                        └──┬───────┬───────┬───────┬──────────┘
                           │       │       │       │
     ┌─────────────────────┘       │       │       └─────────────────────┐
     ▼                             ▼       ▼                             ▼
┌──────────────┐         ┌────────────┐  ┌────────────────┐   ┌──────────────────┐
│  freellmapi  │         │   airllm   │  │ free-claude-   │   │   public-apis    │
│  (34+ LLMs,  │         │ 70B+ em    │  │ code (FCC)     │   │ (dados públicos: │
│  imagem,     │         │ 4GB de     │  │ 53+ providers, │   │  feriados, CEP,  │
│  vídeo)      │         │ VRAM,      │  │ agentes de     │   │  FIPE, wiki,     │
│              │         │ offline    │  │ código free    │   │  dicionário)     │
└──────────────┘         └────────────┘  └────────────────┘   └──────────────────┘
  ✅ JÁ ESTAVA            🆕 NOVO         🆕 NOVO                ✅ JÁ ESTAVA
```

### Papel de cada um

| Repo | No Samuel | Onde mora |
|---|---|---|
| **tashfeenahmed/freellmapi** | Provider LLM (`freellmapi`, `freellmapi_fast/complex/tools`) nas chains **+ NOVO motor de mídia** (imagem/vídeo via `/v1/images` e `/v1/videos`) | `src/services/external/freellmapi.js`, `src/media/providers/freellmapi.js` |
| **lyogavin/airllm** | Provider **`airllm`** — último recurso de reasoning offline. Ponte Python OpenAI-compat (`airllm_bridge.py`) carrega 70B+ layer-wise em ~4GB | `src/media/airllm/airllm_bridge.py`, `src/services/external/airllm.js` |
| **Alishahryar1/free-claude-code** | Providers **`fcc`/`fcc_fast`** nas chains + tool **`fcc_codigo`** (agente de código headless com bateria free) | `src/services/external/freeClaudeCode.js`, `src/tools/native/fcc_codigo.js` |
| **public-apis/public-apis** | Tools `public_apis` / `public_apis_v2` (cotações, feriados, CEP, FIPE, Wikipedia, dicionário) — 0 tokens LLM | `src/tools/native/public_apis*.js` (já existia) |

### Cadeia de fallback resultante (exemplo: reasoning)

```
groq_large → cerebras_large → gemini → mistral → freellmapi → fcc
→ or_deepseek_r1 → or_qwen3_235b → or_r1t_chimera → or_deepseek_v3
→ huggingface → ollama_reasoning (local) → airllm (local, 70B+) → ollama_large
```

Ou seja: **nuvem free → proxy agregador → FCC → Ollama local → AirLLM gigante**.
Nunca mais "sem resposta".

---

## Mídia em tempo real no chat (estilo ChatGPT/Gemini/Meta AI)

O fluxo completo da geração de imagem/vídeo agora é:

1. **Tool dispara** → `gerar_imagem`/`gerar_video` emitem eventos `onProgress`
2. **Pipeline repassa** → execution → server
3. **WS `media_progress`** → interface mostra **card skeleton com shimmer, barra indeterminada e glow laranja** ("Gerando imagem via FreeLLMAPI...")
4. **URL chega** → `finalize` baixa a mídia para `data/media/` (hash sha256, idempotente) e devolve `/media/:hash.ext`
5. **Render** → card com **blur-reveal** (desfocada → foco ao carregar), provider no rodapé, clique abre **lightbox em tela cheia**, vídeo com seek (HTTP Range)

Arquivos-chave:
- `src/media/store.js` — store local (download, hash, MIME allowlist)
- `src/server.js` — rota `/media/:file` (Range 206, cache imutável, path traversal bloqueado)
- `src/pipeline/index.js` — normalização de URLs/data URIs para o store
- `public/app.js` — `showMediaProgress`, `appendMedia`, lightbox
- `public/style.css` — shimmer, blur-reveal, lightbox (`prefers-reduced-motion` respeitado)

---

## Ativação da ENV completa

Adicione ao seu `.env` (o `.env.example` já está atualizado):

```env
# ── FreeLLMAPI — LLMs + MÍDIA (imagem/vídeo) ────────────────────
# 1. Instale: docker run -d -p 8000:8000 freellmapi  (ou guia do repo)
# 2. Cadastre as chaves free no dashboard (Groq, Google, Cerebras…)
FREELLMAPI_URL=http://localhost:8000/v1
FREELLMAPI_API_KEY=
FREELLMAPI_FAST_MODEL=qwen/qwen3-30b-a3b:free
FREELLMAPI_COMPLEX_MODEL=deepseek/deepseek-chat-v3-0324:free
FREELLMAPI_TOOLS_MODEL=mistralai/mistral-small-3.1-24b-instruct:free
FREELLMAPI_IMAGE_MODEL=flux-schnell
FREELLMAPI_VIDEO_MODEL=wan-2.1-t2v
FREELLMAPI_MEDIA_TIMEOUT_MS=120000
FREELLMAPI_VIDEO_POLL_INTERVAL_MS=5000
FREELLMAPI_VIDEO_POLL_TIMEOUT_MS=600000

# ── AirLLM — 70B+ offline (opcional, lento no i7) ───────────────
# 1. pip install airllm
# 2. Ative aqui; a ponte sobe sozinha na primeira chamada
AIRLLM_ENABLED=true
AIRLLM_URL=http://127.0.0.1:7020/v1
AIRLLM_PORT=7020
AIRLLM_MODEL=Qwen/Qwen3-32B
AIRLLM_MAX_LENGTH=128
AIRLLM_TIMEOUT_MS=900000
AIRLLM_HEALTH_TIMEOUT_MS=3000
AIRLLM_API_KEY=

# ── Free Claude Code — 53+ providers free + agente de código ────
# 1. Instale (PowerShell):
#    & ([scriptblock]::Create((irm "https://raw.githubusercontent.com/Alishahryar1/free-claude-code/main/scripts/install.ps1")))
# 2. Abra o Admin UI e configure ao menos uma chave (ex.: NVIDIA_NIM_API_KEY)
# 3. Ative aqui
FCC_ENABLED=true
FCC_BASE_URL=http://127.0.0.1:8317
FCC_API_KEY=
FCC_CHAT_MODEL=nvidia_nim/nvidia/nemotron-3-super-120b-a12b
FCC_AGENT_BIN=fcc-claude
FCC_TIMEOUT_MS=600000
FCC_HEALTH_TIMEOUT_MS=3000
```

Depois: **reinicie o Samuel** (`npm start`).

### Ordem de ativação recomendada

1. **FreeLLMAPI** (maior impacto: 34 providers + mídia num proxy só)
2. **FCC** (segunda camada free + agentes de código)
3. **AirLLM** (só se quiser o recurso extremo offline — no i7 é lento de verdade)

### Como testar cada peça

| Teste | Comando / fala |
|---|---|
| FreeLLMAPI LLM | Pergunte qualquer coisa com o proxy no ar — o router usa nas chains |
| FreeLLMAPI mídia | "crie uma imagem de um lobo na neve" (sem Agnes configurada → cai no FreeLLMAPI) |
| FCC provider | Derrube os outros providers (ou aguarde 429) → chain cai no `fcc` |
| FCC agente | "use o fcc-claude para adicionar testes no projeto X" → tool `fcc_codigo` |
| AirLLM | Sem internet + sem Ollama → chain reasoning termina no `airllm` (lento!) |
| public-apis | "qual a cotação do dólar?" / "feriado dia 7 de setembro?" |
| Mídia no chat | Peça uma imagem → card shimmer → blur-reveal → clique = lightbox |

### Segurança já embutida

- `/media/` só serve `data/media/`, nome hash, MIME em allowlist, Range validado
- Store valida Content-Type + tamanho (200MB cap), nunca guarda input do usuário
- `fcc_codigo` valida agente contra lista fechada, caminho resolvido, timeout próprio
- `envCheck` valida as novas vars no boot e avisa em PT-BR
