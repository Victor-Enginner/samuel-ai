# Sprint 22 — Cognição e voz (achados do teste real de microfone, 2026-09-20)

Origem: o Vitor testou a voz no navegador (`/holo.html`). A cadeia mic → transcrição → Samuel funcionou; o log do servidor
mostrou por que as respostas vinham erradas. Cada item abaixo tem teste em `tests/sprint22_cognition_fixes.test.mjs`
(`node --env-file=.env --test --test-force-exit tests/sprint22_cognition_fixes.test.mjs` → 16/16).

| # | Sintoma | Causa raiz | Correção |
|---|---|---|---|
| 1 | "uma pesquisa para mim aí no YouTube" abriu busca por **"para mim ai"**; frase de conversa com "pesquisas" virou busca no Google | `skillFastPath` casava `pesquis\w*/busc\w*/procur\w*` em qualquer lugar e não validava a busca extraída | `src/pipeline/searchGuard.js`: só verbos de comando; recusa busca sem assunto, frase longa, 1ª pessoa, e `busca/procura` sem dizer onde |
| 2 | O TTS **falou** `tool_call function canaldarkcriarpacotevideo` | o modelo emitiu a chamada de ferramenta como texto e o stream foi direto ao TTS e à tela | `src/tts/toolLeakGuard.js` (marcador partido entre tokens) + `stripToolLeak` na resposta final, ligados em `server.js` |
| 3 | Groq `HTTP 400 invalid JSON schema for tool anydoc` → cai para modelo pior | 16 ferramentas declaram `required: true` **dentro** da propriedade (JSON Schema inválido) | `src/llm/toolSchema.js` normaliza no ponto único (`router.js`); teste percorre as 78 tools. Provado com chamada real: original = 400, normalizado = schema aceito |
| 4 | "ferramentas: 78/78 relevantes" → `HTTP 413` (limite 8000 TPM do Groq) e ferramenta alucinada numa conversa | `selectRelevantTools`: sem nenhuma sobreposição mas com "verbo de ação" (ex.: "**olha**") devolvia **todas** as tools | devolve nenhuma (sem evidência não há ferramenta); `export` para teste |
| 5 | `SemanticMemory add falhou` em TODO turno; a memória nunca funcionou | o ChromaDB baixa o modelo `all-MiniLM-L6-v2` (~79 MB) na 1ª chamada; timeout de 15 s do Node mata o download, que nunca conclui (cache parcial ~24 MB) | `semantic.js`: sem o modelo extraído, add/search/count retornam na hora (avisa 1x); comando `vector_store.py warmup` (baixa sem o timeout). **O download em si depende de autorização do usuário** |
| 6 | 1ª fala após ligar o servidor levava 11–17 s | `warmupTTS` só rodava com o Ollama online | aquece o TTS sempre (3 s após a checagem); medido: 1º áudio 2,4 s |
| 7 | (achado anterior) URL de pasta (`/voice`) derrubava o servidor inteiro | `readFileSync` de diretório (`EISDIR`) fora de try/catch | só serve arquivo (`statSync().isFile()`) |

**Pendências que dependem de decisão:** baixar o modelo de embeddings (`py src/memory/vector_store.py warmup`, ~79 MB);
estilo de conversa (persona/abridores genéricos); limites dos provedores grátis (Groq 8000 TPM, Gemini quota); Ollama desligado.

**Testes existentes:** `sprint19_omniroute_and_defense` tem 1 falha ("jail bloqueia fora do HOME") que depende da profundidade da
pasta do projeto (3 níveis acima cai DENTRO do perfil) — não relacionada a estas mudanças. `p3_tool_calling` chama LLMs reais e oscila com cota dos provedores.

---

## Parte 2 — Persona "Cavaleiro", raciocínio profundo, acesso ao holograma (2026-09-20)

| # | Pedido/sintoma | O que foi feito |
|---|---|---|
| 8 | "técnico, sério, objetivo… filosófico, templário, poeta" | `src/personas/cavaleiro.js`: conteúdo SEMPRE técnico e exato; a voz é solene; a camada filosófica é UMA sentença sóbria, só em tema reflexivo/guerra ou ao fechar explicação substancial, nunca em ação/erro/saudação. Botões no `.env`: `SAMUEL_ESTILO=cavaleiro\|neutro`, `SAMUEL_POESIA=0\|1\|2` (padrão 1). Substitui o tom "levemente informal" da voz `faber` e as respostas-reflexo (emoji/exclamação) |
| 9 | "parâmetros gigantes de raciocínio" | `reasoning_effort` do gpt-oss por perfil: `complex`/`reasoning` = high; `tools` etc. = padrão. Medido (mesma pergunta): low 5 · medium 68 · **high 401** tokens de raciocínio (1,0/1,0/1,5 s). Botões: `LLM_REASONING_EFFORT` (global) e `LLM_REASONING_EFFORT_DEEP`. Voz: `max_tokens` 700→1600 (o raciocínio conta dentro do teto). **Custo:** ~2x tokens no plano grátis do Groq (8000 TPM) |
| 10 | Sem botão/comando para o modo holograma | Botão **HOLO** no cabeçalho do frontend principal; comandos "modo holograma", "iniciar modo holograma", "abrir o holograma" (texto e voz) → `navigate`; "sair do modo holograma"/"voltar ao chat" voltam. Determinístico, sem LLM (`system/navCommands.js`); só rotas internas; "modo chat" NÃO é tratado (já é um modo operacional). Holo ganhou botão **CHAT** |
| 11 | **Frontend principal QUEBRADO** (`Cannot access '_voiceMetrics' before initialization`) | `window.__voiceMetrics = _voiceMetrics` (linha 117) rodava antes do `const` (linha 121): o script morria no carregamento, sem WebSocket. Linha movida. `service-worker.js`: cache `v2`→`v3` (cache-first mantinha a cópia quebrada) |
| 12 | "Presente, Samuel." / "Samuel online, Samuel" | A memória tinha `nome=Samuel` e `nome_usuario=Samuel` (vocativo lido como nome do usuário). `system/nameGuard.js` impede a gravação e o reflexo ignora o dado ruim. **O dado antigo continua no banco** (precisa do nome real do usuário para corrigir) |
| 13 | "Ação sensível: python_skill. Posso executar?" p/ consultar a RAM | Autorização diz O QUE será feito (`pipeline/approvalLabel.js`), sem nome interno nem emoji. 7 skills só de leitura (`ram_usage`, `cpu_usage`, `disk_usage`, `list_processes`, `check_dns`, `firewall_status`, `network_connections`) passaram a `safe` (verificado no código: só `Get-*` e `netstat -ano`) |
| 14 | Resposta longa aparecia cortada no início no holo | legendas guardam até 8000 caracteres e rolam |

Testes novos: `sprint22_persona` (9), `sprint22_reasoning` (5), `sprint22_nav_gate` (9); holo `npm test` 15. Navegação verificada no Chrome (8/8 passos).
**Limites honestos:** "high" não garante acerto — numa resposta técnica real o modelo escreveu "bit de validade" onde é "bit de sujeira" (dirty bit). O tom é do prompt: modelos pequenos podem escorregar.
