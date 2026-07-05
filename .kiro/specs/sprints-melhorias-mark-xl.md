# 🚀 GUIA DE SPRINTS: Evolução Samuel AI (Inspiração MARK XL)

**Para o Agente de Programação (Claude Code):**
Este documento contém o roteiro de implementação de novas funcionalidades e melhorias na arquitetura do Samuel AI, inspiradas no projeto MARK XL. 
O objetivo é realizar as alterações passo a passo, garantindo que o núcleo do sistema (Node.js + arquitetura de 10 estágios) continue funcionando perfeitamente.

---

## 🎯 SPRINT 1: Integração do OpenRouter e Fallback Robusto
**Objetivo:** Adicionar o OpenRouter como provedor LLM principal, garantindo acesso a modelos gratuitos poderosos com failover inteligente.

**Tarefas:**
1. **Atualizar `.env.example` e documentação:**
   - Adicionar variáveis `LLM_PROVIDER=openrouter`
   - Adicionar `OPENROUTER_API_KEY=`
   - Adicionar `OPENROUTER_MODEL=meta-llama/llama-3.1-8b-instruct:free`
   - Adicionar configuração de `FALLBACK_PROVIDERS=groq,gemini,ollama`
2. **Atualizar `src/llm/router.js`:**
   - Implementar integração nativa com a API do OpenRouter.
   - Implementar a lógica de cascata (fallback) conforme `FALLBACK_PROVIDERS` caso o provedor principal retorne 429 ou erro.
3. **Pré-aquecimento (Warmup) Local:**
   - Se Ollama for selecionado ou acionado via fallback, implementar uma chamada invisível assíncrona na inicialização do servidor para pré-carregar o modelo na RAM/VRAM.

---

## 🎯 SPRINT 2: Substituição da Engine de Voz (TTS) e Otimização do Streaming
**Objetivo:** Elevar a qualidade da fala offline e reduzir o tempo de resposta percebido.

**Tarefas:**
1. **Integrar Kokoro TTS:**
   - Substituir ou adicionar KOKORO como motor TTS alternativo ao Piper (em `src/tts/` e scripts Python).
   - Configurar Kokoro para suportar nativamente vozes em PT-BR com altíssima qualidade e funcionamento 100% offline.
2. **Aperfeiçoar o Streaming Verdadeiro:**
   - Atualmente o Samuel divide o texto em chunks de ~280 caracteres (`splitIntoTTSChunks`).
   - Alterar a lógica no `server.js` e `finalize.js` para que o áudio do primeiro chunk comece a ser **sintetizado e tocado enquanto o LLM ainda está gerando o resto do texto** (Streaming Real).

---

## 🎯 SPRINT 3: Transcrição Rápida e Live Reload de Configurações
**Objetivo:** Melhorar a escuta e permitir personalização instantânea pelo usuário, sem dor de cabeça.

**Tarefas:**
1. **Integrar Faster-Whisper (STT):**
   - Atualizar a opção de STT offline para usar `faster-whisper` em vez do Whisper padrão para reduzir latência e suportar detecção automática do idioma PT-BR.
2. **Live Reload (Troca de Configuração ao Vivo):**
   - No servidor (`server.js`) e no Frontend (`public/app.js`), implementar a capacidade de mudar o modelo de IA, voz do TTS ou provedor de LLM **sem precisar reiniciar o servidor**.
   - Quando o usuário atualizar via interface (HUD/Menu), o estado no Node.js e no `.env` (ou banco SQLite de configurações) deve refletir isso imediatamente para a próxima mensagem.

---

## 🎯 SPRINT 4: Novas Ferramentas (Visão Computacional e Controle)
**Objetivo:** Dar "olhos" e "mãos" reais ao Samuel AI no ambiente Windows.

**Tarefas:**
1. **Criar a Tool `screen_analysis` (Visão):**
   - Em `src/tools/native/`, criar uma ferramenta que tira um screenshot silencioso.
   - Passar a imagem para o provedor ativo (ex: Gemini Flash via OpenRouter ou Groq Llama-3.2-Vision).
   - Retornar o contexto da tela para o assistente responder perguntas como "O que tem na minha tela agora?".
2. **Criar a Tool `computer_control` (Mãos):**
   - Usar `pyautogui` ou equivalente em script Python integrado ao Node.
   - Permitir mover mouse, clicar, rolar a tela e usar atalhos de teclado (ex: silenciar som do PC com um comando).

---

## 📏 REGRAS DE EXECUÇÃO PARA O CLAUDE
- **NÃO DESTRUA O PIPELINE:** A arquitetura em 10 estágios (Arbiter, PlanGeneration, Execution, etc.) do Samuel é brilhante. Insira as melhorias *dentro* deste fluxo.
- **MANTENHA A FILOSOFIA LOCAL-FIRST:** Ferramentas novas (como KOKORO) devem rodar primordialmente locais.
- **CUSTO ZERO:** Tudo baseado no OpenRouter deve focar nas tags `:free`.
- Teste as integrações isoladamente (ex: crie o script de `screen_analysis.js` isolado, depois integre ao `loader.js`).