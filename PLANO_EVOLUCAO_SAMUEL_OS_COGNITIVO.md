# Plano de Evolucao Samuel AI - OS Cognitivo

Este documento transforma a visao do Samuel em um plano de evolucao real: um assistente local, cognitivo, com memoria, ferramentas, voz, producao de conteudo, desenvolvimento assistido e operacao segura no computador.

O objetivo nao e criar "mais um chatbot". O objetivo e evoluir o Samuel para um operador pessoal: ele entende contexto, planeja, pede permissao, executa, registra o que aprendeu e melhora o proximo ciclo.

## Principios

- Local-first: o Samuel deve funcionar no PC do usuario sempre que possivel.
- Humano no comando: login, pagamento, publicacao, exclusao e acoes sensiveis exigem confirmacao.
- Pipeline antes de improviso: cada capacidade deve entrar no estagio correto do pipeline.
- Skills pequenas e testaveis: ferramentas devem fazer uma coisa bem feita.
- Memoria util, nao acumulacao: lembrar preferencias, projetos, decisoes e historico resumido.
- Agente com verificacao: planejar, executar, validar resultado e reportar.
- Producao real: cada sprint deve terminar com algo que o usuario consegue usar.

## Referencias de Arquitetura

- Anthropic - Building Effective Agents: usar blocos simples, workflows compostos e agentes somente quando a autonomia realmente compensa.
  https://www.anthropic.com/research/building-effective-agents
- OpenAI Agents SDK: agentes com tools, handoffs, guardrails, sessoes e human review.
  https://openai.github.io/openai-agents-python/
- OpenAI Agents Guide: crescer de um agente simples para orquestracao, handoffs, guardrails e observabilidade.
  https://developers.openai.com/api/docs/guides/agents
- Google Gemini Function Calling: transformar linguagem natural em chamadas estruturadas para ferramentas reais.
  https://ai.google.dev/gemini-api/docs/function-calling
- Google Gemini Grounding: respostas ancoradas em busca para reduzir alucinacao em assuntos atuais.
  https://ai.google.dev/gemini-api/docs/google-search
- Perplexity Search API: busca estruturada e ranqueada para pesquisa em tempo real.
  https://docs.perplexity.ai/docs/search/quickstart

## Estado Atual do Samuel

O Samuel ja tem uma base avancada:

- Pipeline cognitivo em 10 estagios.
- WebSocket, interface web, voz e TTS.
- Roteador multi-provider com perfis de modelo.
- Tools nativas, user-tools e Python skills.
- Memoria SQLite e componentes semanticos.
- Execucao local de acoes no Windows.
- Healer, diagnosticos, busca, automacoes e skills do usuario.

O plano abaixo evolui essa base sem reescrever tudo.

## Progresso Atual

- Sprint 1 iniciada e primeira entrega concluida:
  - Coletor `src/system/diagnostic.js`.
  - Tool `diagnostico_sistema`.
  - Rota `/api/system/diagnostic`.
  - Card "Linha de Vida" em `public/status.html`.
  - Comando `npm run start:safe` com checagem de portas.
  - Teste `tests/sprint1_diagnostic.test.mjs`.
- Sprint 2 iniciada e primeira entrega concluida:
  - Snapshot `src/system/workingMemory.js`.
  - Tool `memoria_trabalho_status`.
  - Rota `GET /api/sessions/current?sessionId=...`.
  - Injeção automatica de `session_id` em tools que declaram esse parametro.
  - Teste `tests/sprint2_working_memory.test.mjs`.
- Sprint 3 iniciada e primeira entrega concluida:
  - Arbiter registra `arbiterDecision` com rota, fonte e tipo de intenção.
  - Comandos depois de saudação/agradecimento não são reduzidos a reflexo/cache.
  - Intenção `command` reconhecida por regex estrutural sempre segue fluxo complexo.
  - Teste `tests/sprint3_anti_hijack.test.mjs`.
  - Regressão P0 validada em `tests/p0_fastpaths.test.mjs`.
- Sprint 4 iniciada e primeira entrega concluida:
  - Catalogo `src/tools/catalog.js` com schema, parametros, risco e validação.
  - Executor bloqueia argumentos invalidos antes de chamar a tool.
  - Approval gate considera risco por tool e por argumentos (`file_io delete`, `python_skill computer_control`, etc.).
  - Tool `tools_catalogo`.
  - Rota `GET /api/tools/catalog`.
  - Teste `tests/sprint4_tool_contracts.test.mjs`.
- Sprint 5 iniciada e primeira entrega concluida:
  - Modulo `src/system/assistedBrowser.js` com sites favoritos e estado de login humano por sessao.
  - Tool `navegador_assistido`.
  - Acoes: `abrir`, `continuar`, `cancelar`, `status`, `listar`.
  - Sites por categoria: pesquisa, imagem, video, voz, edicao e publicacao.
  - Login humano: Samuel abre o site, pede login e espera o usuario dizer "pronto".
  - Catalogo marca YouTube Studio/publicacao como sensivel.
  - Teste `tests/sprint5_assisted_browser.test.mjs`.
- Sprint 6 iniciada e primeira entrega concluida:
  - Tool `canal_dark_gerar_ideias` para ideacao por nicho.
  - Tool `canal_dark_criar_pacote_video` expandida com `ideias_nicho.md`, `capcut_import_order.txt`, `producao_status.json` e `assets/README.md`.
  - Opcoes `abrir_pasta` e `abrir_capcut`.
  - Status de producao deixa claro o que esta pronto e o que falta.
  - Testes `tests/canal_dark_pacote.test.mjs` e `tests/sprint6_canal_dark_producer.test.mjs`.
- Sprint 7 iniciada e primeira entrega concluida:
  - Modulo `src/system/internalAgents.js` com especialistas internos determinísticos.
  - Especialistas: pesquisador, roteirista, diretor visual, editor assistente, revisor e publicador.
  - Tool `agentes_especialistas`.
  - Workflow completo para canal dark/producao faceless sem depender de LLM.
  - `planGeneration` reconhece melhor pedidos sobre especialistas, roteiro, visual, editor, revisor e publicador.
  - Teste `tests/sprint7_internal_agents.test.mjs`.
- Sprint 8 iniciada e primeira entrega concluida:
  - Modulo `src/system/devProject.js` para analise segura de projeto antes de editar.
  - Tool `dev_projeto_analisar`.
  - Detecta stack, framework, scripts, testes, git dirty e arquivos grandes.
  - Sugere comandos de validacao.
  - Catalogo marca `codar` por risco: `planejar` seguro, `editar` sensivel, `completo` perigoso.
  - Teste `tests/sprint8_dev_professional.test.mjs`.
- Sprint 9 iniciada e primeira entrega concluida:
  - Modulo `src/system/runAudit.js` com trilha das ultimas execucoes do pipeline.
  - Registro de estagios, skips, paradas, erros, decisoes cognitivas e tools usadas.
  - Tool `auditoria_pipeline`.
  - Rotas `GET /api/audit/runs`, `GET /api/audit/latest` e `GET /api/audit/run?id=...`.
  - Teste `tests/sprint9_run_audit.test.mjs`.
- Sprint 10 iniciada e primeira entrega concluida:
  - Biblioteca persistente de rotinas em `data/routines.json`.
  - Rotina padrao `canal dark` para ambiente de producao faceless.
  - Tool `rotinas_usuario` para criar, listar, detalhar, preparar e remover rotinas.
  - `/api/macros` agora tambem expõe `routines`.
  - `skillFastPath` reconhece `modo canal dark` / `ativa rotina X` e pede confirmacao antes de executar.
  - Teste `tests/sprint10_user_routines.test.mjs`.
- Sprint 11 iniciada e primeira entrega concluida:
  - Modulo `src/system/voiceControl.js` com status de voz, vozes por evento e cancelamento testavel.
  - Barge-in no WebSocket: `barge_in` / `cancel_generation` interrompem geracao e fala ativa.
  - Frontend interrompe fala ao iniciar entrada de voz ou cancelar.
  - Rotas `/api/voice/status`, `/api/wakeword`, `/api/wakeword/start` e `/api/wakeword/stop`.
  - Wake word opcional via `src/voice/wakeword_manager.js` e `src/voice/wakeword.py`.
  - Teste `tests/sprint11_voice_operational.test.mjs`.
- Sprint 12 iniciada e primeira entrega concluida:
  - Modulo `src/system/operationModes.js` com modos por sessao, contexto e filtro de tools.
  - Modos: chat, desenvolvedor, canal_dark, pesquisa, estudo, diagnostico e trabalho.
  - Tool `modo_operacao`.
  - Rota `/api/modes`.
  - Pipeline injeta contexto do modo ativo no prompt e filtra tools por modo.
  - `skillFastPath` reconhece comandos explicitos de modo operacional.
  - Teste `tests/sprint12_operation_modes.test.mjs`.

## Sprint 1 - Estabilidade e Linha de Vida

Objetivo: garantir que o Samuel sempre consiga iniciar, diagnosticar o proprio estado e explicar o que esta quebrado.

Entregaveis:

- Comando unico de boot com checagem de portas.
- Diagnostico de servidor, Ollama, providers, banco, voz e tools.
- Tela de status confiavel.
- Botao ou comando "Samuel, diagnostico completo".
- Relatorio curto: online, degradado ou quebrado.

Arquivos provaveis:

- `src/server.js`
- `src/tools/native/diagnostico_modelos.js`
- `src/tools/executor.js`
- `public/status.html`
- `public/app.js`

Aceite:

- Se a porta estiver ocupada, o Samuel informa qual processo esta usando.
- Se Ollama estiver desligado, ele explica que a nuvem ainda pode responder se `ROUTING_MODE=cloud`.
- Nenhum erro tecnico cru deve aparecer sem traducao humana.

## Sprint 2 - Memoria de Trabalho Real

Objetivo: fazer o Samuel lembrar o contexto vivo da conversa, sem depender apenas do historico bruto.

Entregaveis:

- Historico recente de 12 a 16 mensagens injetado no prompt.
- Resumo rolante da sessao.
- Persistencia por `sessionId`.
- Comando "limpar conversa" com limpeza da sessao atual.
- Memoria separada por projeto, conversa e preferencia do usuario.

Arquivos provaveis:

- `src/pipeline/summarize.js`
- `src/memory/index.js`
- `src/server.js`
- `public/app.js`

Aceite:

- Recarregar a pagina nao deve apagar o contexto da conversa atual.
- O Samuel deve responder follow-ups como "faz isso do jeito anterior" sem se perder.

## Sprint 3 - Arbiter Cognitivo e Anti-Sequestro

Objetivo: impedir que reflexos, cache e respostas prontas roubem mensagens complexas.

Entregaveis:

- Reflexos so com match exato de mensagem curta.
- Cache com checagem semantica + limite de risco.
- Classificacao entre saudacao pura, comando, pergunta, projeto, desabafo e follow-up.
- Logs limpos dizendo por que uma rota foi escolhida.

Arquivos provaveis:

- `src/pipeline/arbiter.js`
- `src/pipeline/reflex.js`
- `src/pipeline/responseCache.js`
- `src/pipeline/queryRewrite.js`

Aceite:

- "oi, cria um roteiro para canal dark" nao pode virar so saudacao.
- Follow-ups devem herdar contexto antes de selecionar tool.

## Sprint 4 - Tool Calling Profissional

Objetivo: aproximar o Samuel de modelos como Claude, Gemini e ChatGPT no uso estruturado de ferramentas.

Entregaveis:

- Schema padronizado para todas as tools.
- Validacao de input antes de executar.
- Resultado sempre estruturado: sucesso, erro, dados, mensagem humana.
- Registro de tools disponiveis com descricao curta e exemplos.
- Separacao entre tools seguras, sensiveis e perigosas.

Arquivos provaveis:

- `src/tools/executor.js`
- `src/tools/native/*.js`
- `src/tools/user-tools/*.js`
- `src/pipeline/approvalGate.js`

Aceite:

- O LLM escolhe ferramentas por descricao, nao por prompt gigante.
- Tools perigosas pedem confirmacao antes de agir.

## Sprint 5 - Navegador Assistido com Login Humano

Objetivo: permitir que o Samuel use sites onde o usuario ja esta logado, sem guardar senha.

Entregaveis:

- Tool para abrir site em navegador padrao.
- Estado "aguardando login".
- Mensagem padrao: "Senhor, entre na sua conta. Quando terminar, diga pronto."
- Continuacao de fluxo apos o usuario dizer "pronto".
- Lista de sites favoritos por categoria.

Categorias:

- Pesquisa: YouTube, Google, Perplexity, Notion.
- Imagem: Krea, Leonardo, Ideogram, DALL-E, Midjourney, SeaArt, TensorArt.
- Video: Runway, Krea Video, Kling, Pika, Luma.
- Voz: Piper local, ElevenLabs, PlayHT, Edge TTS.
- Edicao: CapCut, DaVinci Resolve.
- Publicacao: YouTube Studio.

Arquivos provaveis:

- `src/tools/native/browser_control.js`
- `src/tools/native/browser_open.js`
- `src/pipeline/approvalGate.js`
- `src/pipeline/execution.js`

Aceite:

- Samuel nunca pede nem armazena senha.
- Se o site exigir login, ele pausa e espera o usuario.
- Publicacao/upload exige confirmacao explicita.

## Sprint 6 - Modo Produtor de Canal Dark

Objetivo: criar um fluxo completo de producao de video, deixando o usuario apenas com a curadoria e edicao final.

Entregaveis:

- Tool `canal_dark_criar_pacote_video`.
- Pasta por video com roteiro, prompts, cenas, narracao, legenda e checklist.
- Gerador de ideias por nicho.
- Gerador de roteiro curto, medio e longo.
- Gerador de prompts por cena.
- Preparacao de assets para CapCut.

Estrutura da pasta:

```text
videos/
  2026-07-02_oceano_misterioso/
    roteiro.md
    cenas.json
    prompts_imagens.md
    narracao.txt
    narracao.wav
    legendas.srt
    titulo_descricao_tags.md
    checklist_capcut.md
    assets/
```

Aceite:

- Um comando deve gerar um pacote editavel.
- O usuario consegue abrir a pasta e montar no CapCut sem pedir mais nada.

## Sprint 7 - Agentes Especialistas Internos

Objetivo: criar papeis internos sem transformar o sistema em bagunca multiagente.

Agentes internos:

- Pesquisador: encontra referencias e fontes.
- Roteirista: cria estrutura narrativa.
- Diretor visual: gera prompts de imagem/video.
- Editor assistente: cria checklist de montagem.
- Revisor: verifica qualidade, riscos e repeticao.
- Publicador: prepara titulo, descricao, tags e thumbnail.

Implementacao recomendada:

- Comecar como "perfis" dentro do planGeneration.
- Evoluir para handoffs somente quando o fluxo estiver estavel.

Arquivos provaveis:

- `src/pipeline/planGeneration.js`
- `src/llm/router.js`
- `src/pipeline/criticVerify.js`

Aceite:

- Cada agente interno tem entrada e saida clara.
- O usuario ve um resumo do que cada etapa decidiu.

## Sprint 8 - Desenvolvedor Profissional Dentro do Samuel

Objetivo: transformar o Samuel em auxiliar de desenvolvimento inspirado em Codex, Claude, Gemini e ChatGPT.

Entregaveis:

- Modo `dev_assistant`.
- Leitura de projeto com mapa de arquivos.
- Plano antes de editar.
- Patches pequenos.
- Testes apos alteracao.
- Relatorio final com arquivos alterados.
- Protecao contra reescrita gigante e truncada.

Ferramentas:

- `projeto_contexto`
- `file_io`
- `codar`
- testes via `npm test`, `node --check`, `python -m py_compile`

Aceite:

- Samuel nao altera arquivos grandes sem plano.
- Samuel nunca mexe em varios arquivos criticos sem checkpoint.
- Toda mudanca tem validacao.

## Sprint 9 - Observabilidade, Auditoria e Diario de Decisoes

Objetivo: dar ao usuario visibilidade real do que o Samuel pensou, decidiu e executou.

Entregaveis:

- Timeline por mensagem.
- Estagio escolhido pelo pipeline.
- Modelo usado.
- Tools chamadas.
- Tempo por etapa.
- Erros traduzidos.
- Diario de decisoes do projeto.

Arquivos provaveis:

- `src/pipeline/index.js`
- `src/llm/router.js`
- `src/tools/executor.js`
- `public/status.html`

Aceite:

- O usuario consegue responder: "por que o Samuel fez isso?"
- Diagnostico de IA deixa de ser uma tela vazia ou confusa.

## Sprint 10 - Aprendizado e Macros do Usuario

Objetivo: permitir que o Samuel aprenda fluxos repetidos e transforme em automacoes seguras.

Entregaveis:

- Macros nomeadas pelo usuario.
- Exemplo: "modo canal dark", "modo trabalho", "modo estudo".
- Gravacao de passos aprovados.
- Reexecucao com confirmacao.
- Biblioteca de rotinas.

Arquivos provaveis:

- `src/pipeline/userMacros.js`
- `src/memory/index.js`
- `src/tools/native/modo_trabalho.js`

Aceite:

- "Samuel, ativa modo canal dark" abre apps, sites e pasta certa.
- Samuel pergunta antes de acoes externas como publicar, comprar ou apagar.

## Sprint 11 - Voz Operacional

Objetivo: fazer a voz deixar de ser enfeite e virar interface de comando.

Entregaveis:

- Wake word opcional.
- Barge-in: interromper fala do Samuel.
- Endpointing melhor: detectar fim da fala.
- Confirmacoes por voz.
- Voz diferente para alerta, erro e execucao.

Arquivos provaveis:

- `src/voice/wakeword.py`
- `src/voice/wakeword_manager.js`
- `src/mic/whisper_listen.py`
- `src/tts/index.js`

Aceite:

- O usuario consegue conduzir um fluxo sem digitar.
- Samuel para de falar quando o usuario interrompe.

## Sprint 12 - OS Cognitivo Pessoal

Objetivo: unir tudo em modos de operacao.

Modos:

- Chat normal.
- Modo desenvolvedor.
- Modo canal dark.
- Modo pesquisa.
- Modo estudo.
- Modo diagnostico.
- Modo trabalho.

Entregaveis:

- Seletor de modo na UI.
- Prompt e tools filtradas por modo.
- Memoria por modo.
- Dashboard de producao.
- Historico de entregas.

Aceite:

- O Samuel deixa de ser apenas uma conversa.
- Ele vira uma central operacional do PC.

## Sprint 13 - Consolidacao e Checkpoint

Objetivo: proteger o trabalho acumulado das sprints e deixar os modos operacionais acessiveis na interface.

Entregaveis:

- `.gitignore` cobrindo artefatos locais de runtime, debug, scratch, pycache e videos gerados.
- Chip `MODO` no topo da UI mostrando o modo ativo da sessao.
- Aba `MODOS` na sidebar para trocar entre chat, desenvolvedor, canal dark, pesquisa, estudo, diagnostico e trabalho.
- Botao para voltar ao chat normal.
- Teste de regressao leve travando a presenca da UI de modos e dos ignores de seguranca.

Aceite:

- O usuario consegue ver e trocar o modo ativo sem digitar comando.
- Arquivos gerados pelo runtime deixam de poluir o versionamento.
- A sprint fica validada por `tests/sprint13_consolidation.test.mjs`.

## Ordem Recomendada

1. Sprint 1: estabilidade.
2. Sprint 2: memoria de trabalho.
3. Sprint 3: arbiter e anti-sequestro.
4. Sprint 4: tool calling profissional.
5. Sprint 5: navegador com login humano.
6. Sprint 6: produtor de canal dark.
7. Sprint 7: agentes especialistas internos.
8. Sprint 8: desenvolvedor profissional.
9. Sprint 9: observabilidade.
10. Sprint 10: macros.
11. Sprint 11: voz operacional.
12. Sprint 12: OS cognitivo.
13. Sprint 13: consolidacao e checkpoint.

## Primeira Implementacao Recomendada

Comecar por uma entrega pequena, util e segura:

```text
canal_dark_criar_pacote_video
```

Entrada:

```json
{
  "tema": "5 descobertas assustadoras no oceano",
  "duracao": "60 segundos",
  "estilo": "documentario tenso",
  "plataforma": "shorts",
  "usar_voz": true,
  "abrir_capcut": false
}
```

Saida:

- Pasta criada.
- Roteiro pronto.
- Prompts por cena.
- Narracao em texto.
- Legendas SRT.
- Sugestoes de titulo, descricao e tags.
- Checklist de edicao.

Essa primeira tool da valor imediato sem depender de controlar sites instaveis. Depois ela pode ganhar integracoes com Krea, Leonardo, ElevenLabs, YouTube Studio e CapCut.

## Regra de Ouro

Samuel deve evoluir como um profissional calmo:

1. Entende.
2. Planeja.
3. Pede permissao se precisar.
4. Executa pequeno.
5. Valida.
6. Explica.
7. Aprende.

Essa e a diferenca entre um chatbot que responde e um assistente que trabalha.
