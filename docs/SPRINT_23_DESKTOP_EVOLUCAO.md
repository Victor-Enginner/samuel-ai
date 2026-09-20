# Sprint 23 — Samuel de desktop, fidelidade, apps externos e rosto humanoide

Origem: conversa real de 2026-09-20 (vídeo do Lumen / "descubra onde está o CapCut"). O Samuel afirmou "vídeo criado em Pictures"
quando só existia um pacote de texto, vazou JSON de ferramenta no chat e disse que "não havia ferramenta" para achar um programa.

## 1. Programas do PC — `abrir_programa`
`src/system/appFinder.js` + `src/tools/native/abrir_programa.js`. Índice de programas instalados (Menu Iniciar, Loja, App Paths; 1 chamada
PowerShell, cache de 10 min, reescaneia se não achar). Nomes falados/mal transcritos ("ketchup" → CapCut). **Só abre o que está no índice**,
confirma o processo (`tasklist`) e, se não confirmar, diz "enviei o comando, não consegui confirmar". Score < 0.8 → "não vou adivinhar".

## 2. Roteamento por intenção e fidelidade
- `src/pipeline/intentTools.js`: frase → poucas ferramentas certas (teto de 8 em `selectRelevantTools`; mandar as 78 estoura o Groq).
- `buildSystemPrompt`: seção **FIDELIDADE** (relatar só o que a ferramenta confirmou; pacote de produção ≠ vídeo; nunca dizer que não há ferramenta).
- `toolLeakGuard`: também corta `{"tool": …}` / `{"action": …}` (streaming, mesmo partido em tokens).
- `summarize.js`: o resumo não transforma alegação do assistente em fato ("não confirmado").
- `catalog.js`: risco das ferramentas novas (default seria "safe"); achado do loop: `youtube_agent_install` e `flowise_execute` estavam "safe" → `sensitive`.

## 3. Vídeo de verdade — `video_renderizar`
`src/video/{videoRenderer.js,render_slides.py}`: slides (Pillow) + narração Piper + ffmpeg + SRT; **verifica com ffprobe** (vídeo+áudio+duração).
Saída só dentro do HOME, nunca sobrescreve. Vídeo entregue: `C:\Users\Victor Ads\Pictures\Samuel\videos\2026-09-20_como-funciona-o-lumen-o-agente-de-youtube\` (3 min 38 s, 1280×720).
`canal_dark_criar_pacote_video` agora diz explicitamente que é pacote de texto e abre o CapCut via `appFinder` com verificação.

## 4. Organizador de arquivos — `organizar_arquivos`
`src/system/fileOrganizer.js`: **planejar** (não move nada) → **aplicar** (risco `dangerous`, exige aprovação) → **desfazer** (manifesto).
Nunca apaga/sobrescreve; recusa raiz do HOME/drive/Windows/AppData/pastas de projeto; ignora atalhos, ocultos, recentes (<10 min) e symlinks;
revalida cada arquivo na aplicação. Testado num HOME falso.

## 5. Base de modelos de IA — `modelos_ia`
`data/modelos_ia.json` (clássicos que existem até hoje + fronteira + pesos abertos + AGI). Cada item: fontes, data, confiança.
Modelo inexistente → "não consta na base; não vou inferir". URLs verificadas em 2026-09-20: todas 200, exceto openai.com/dl.acm.org/doi.org (403 a robôs) → confiança "media".
Itens de fronteira marcados "media" NÃO foram confirmados no site do fabricante.

## 6. Apps externos — `apps_externas`, `moneyprinter`, `minimax_cli`
Clones rasos em `external/`: `open-generative-ai`, `open-higgsfield-ai`, `open-notebook`, `minimax-cli` (+ o MoneyPrinter do usuário em `Desktop\MONEY PRINTER`).
Registro em `data/apps_externas.json`; o modelo só escolhe um `id`. Ciclo de vida verificado (`src/system/externalApps.js`): "rodando" só após a URL de saúde
responder; `parar` só encerra PIDs que o Samuel iniciou; `instalar` = `dangerous`, `npm install` sempre `--ignore-scripts`.

| App | Situação real neste PC | Custo |
|---|---|---|
| MoneyPrinter | pronto para iniciar (`.venv` existe); precisa das chaves no `.env` dele | grátis com LLM free-tier/Ollama |
| Open Generative AI | sem `node_modules` → `instalar` (baixa 3 submódulos de terceiros) | app grátis; modelos hospedados = créditos MuAPI |
| Open Higgsfield AI | idem; é o subconjunto antigo do anterior (referência) | idem |
| Open Notebook | **bloqueado: Docker não instalado** (e a virtualização não ativa na BIOS) | grátis (local) |
| MiniMax CLI | `mmx` não instalado; login feito por você | **pago** (Token Plan) |

`moneyprinter gerar` nunca liga o upload automático no YouTube. `minimax_cli` roda `execFile` com argv (sem shell) e nunca lê/pede chaves.

## 7. Loop de evolução — `npm run evolve`
`scripts/evolution/`: cenários determinísticos de falhas reais + regressão (sprint 22–23) + reflexão sobre respostas reais do histórico (somente leitura)
+ comparação com o ciclo anterior + relatório de hipóteses (`data/evolution/RELATORIO.md`). Para sozinho: sem falhas, platô ou limite de ciclos.
`--live --live-max N` conversa com o servidor real (gasta cota). **Não altera o código sozinho** — propõe; correção é revisada.

## 8. Rosto humanoide (holo)
`holo/src/robot/{buildHumanoid.ts,humanoidMaterials.ts,HumanoidBust.tsx}`: crânio esculpido por relevo analítico (sobrancelha, órbitas, nariz, maçãs, boca, queixo),
carcaça **branca** brilhante (referência do usuário; `?shell=dark` = grafite), órbitas em metal escuro, olhos em brasa (íris mecânica, pálpebras para as 12 expressões),
boca em fenda com equalizador e queda de mandíbula, pescoço mecânico, juntas luminosas. `?head=visor` volta à viseira antiga.

## 9. Vídeo generativo — `video_ia` (fal.ai / OpenRouter) e o que é grátis de verdade
Pesquisado em 2026-09-20. **Não existe vídeo generativo em nuvem 100% grátis**: fal.ai e OpenRouter cobram por uso (fal dá créditos iniciais modestos;
os modelos `:free` do OpenRouter são só de texto; todos os modelos de vídeo do OpenRouter têm preço). Por isso o `video_ia` tem **trava de custo**
(`VIDEO_IA_MAX_USD`, padrão 0,50 USD) que recusa ANTES de qualquer requisição; `gerar` é `dangerous` (aprovação). O MP4 é baixado (só HTTPS, nunca sobrescreve)
para `~/Videos/Samuel/video_ia/` e verificado com ffprobe. Chaves ficam no `.env` do usuário (`FAL_KEY`; OpenRouter reaproveita `OPENROUTER_API_KEY`).

| Caminho | Custo | Observação |
|---|---|---|
| `video_renderizar` | grátis | slides + voz Piper + legendas (feito e verificado) |
| `moneyprinter` | grátis | stock footage do Pexels (chave gratuita) + voz + legendas; projeto do usuário |
| fal.ai — LTX Video (preview) | ~0,02 USD/vídeo | tabela de preços de referência em `src/media/videoIa.js` |
| fal.ai — Wan 2.2 A14B (open-weights) | 0,04–0,08 USD/s | 480p–720p |
| OpenRouter — Veo/Wan/Seedance/Sora | pago (créditos) | `POST /api/v1/videos` assíncrono |
| Local no PC | inviável | RX 580 sem CUDA/ROCm no Windows; sd.cpp (Vulkan) só faz IMAGEM; Wan2GP exige GPU CUDA/ROCm |
| Colab/Kaggle (GPU grátis) | grátis com limites | rodar Wan 2.1 1.3B / LTX-Video num notebook — não testado aqui |

Testado contra servidores simulados (fila, poll, download autenticado, falha, URL insegura, trava de custo); **não** testado contra as APIs reais (sem `FAL_KEY`).
O **Open Generative AI** foi instalado (`npm install --ignore-scripts` + submódulos + build) e sobe pelo Samuel (HTTP 200 em :3100, `parar` encerra a árvore).
Os modos locais dele existem só no app desktop Electron (não no `npm run dev`).
