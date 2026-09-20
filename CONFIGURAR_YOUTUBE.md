# 🎬 Configurar YouTube Automation (Lumen) + Canal Dark no Samuel AI

Guia completo para o modo automático de criação de vídeos e canais dark (faceless).

---

## ✅ O que já está pronto (feito agora)

| Item | Status |
|---|---|
| Lumen (youtube-automation-agent v2.10.0) instalado em `youtube-automation-agent/` | ✅ já estava |
| Dependências Node (`node_modules`) | ✅ já estava |
| `.env` do Lumen criado com config custo-zero (slideshow + TTS local) | ✅ feito |
| Tool `youtube_agent_install` corrigida (caminho do Lumen + Windows) | ✅ feito |
| Samuel conectado ao Lumen via `YOUTUBE_AGENT_URL=http://localhost:3456` | ✅ já estava |
| Tools de canal dark (`canal_dark_gerar_ideias`, `canal_dark_criar_pacote_video`) | ✅ já estavam |

## 🔑 O que VOCÊ precisa preencher (2 chaves)

### 1. AI Provider (obrigatório — cérebro dos agentes)

O Lumen usa IA para escrever roteiros, gerar imagens e títulos. Recomendo **Gemini** (free tier):
1. Acesse https://aistudio.google.com/apikey
2. Crie uma API key
3. Abra `youtube-automation-agent/.env` e descomente:
   ```
   GEMINI_API_KEY=sua_chave_aqui
   ```

Alternativas: `OPENROUTER_API_KEY` (openrouter.ai) ou `GLM_API_KEY` (z.ai).

### 2. YouTube Data API (obrigatório só para PUBLICAR/AGENDAR)

> Se você só quiser GERAR vídeos (roteiro, narração, thumbnail) e publicar manualmente,
> pode pular esta etapa por enquanto.

1. Acesse https://console.cloud.google.com/
2. Crie um projeto (ex: "lumen-youtube")
3. Menu **APIs e Serviços → Biblioteca** → busque **"YouTube Data API v3"** → **Ativar**
4. **Tela de consentimento OAuth**: tipo *External*, preencha nome/e-mail, e em
   **Test users** adicione o e-mail da sua conta Google do canal
5. **Credenciais → Criar credencial → OAuth client ID → Tipo: "Desktop app"**
6. Copie **Client ID** e **Client Secret** para o `.env` do Lumen:
   ```
   GOOGLE_CLIENT_ID=xxxx.apps.googleusercontent.com
   GOOGLE_CLIENT_SECRET=GOCSPX-xxxx
   ```
7. Na primeira publicação o Lumen abre o navegador para você autorizar (fluxo OAuth desktop)

---

## 🚀 Como usar (4 modos)

### Modo 0 — Comando único: PRIMEIRO VÍDEO ⚡

Tudo em uma frase: *"Cria meu primeiro vídeo do canal dark sobre misterios do oceano"*

A tool `youtube_primeiro_video` faz sozinha: checa o Lumen → gera 8 ideias → escolhe o tema →
cria o pacote completo → abre a pasta → agenda lembrete de revisão em 2h.
Já testado e funcionando (pacote criado em `~/Videos/Samuel/canal-dark/`).

### Modo A — Pacote de vídeo dark (100% local, sem Lumen, funciona AGORA)

O Samuel cria a pasta de produção completa em `~/Videos/Samuel/canal-dark/`:
roteiro, cenas com timing, prompts de imagem, narração, legendas .SRT, títulos/tags e
checklist de edição no CapCut.

**Fale no chat ou por voz:**
- *"Gere ideias de vídeos sobre misterios do oceano para shorts"*
- *"Crie um pacote de vídeo sobre o naufrágio mais misterioso da história, 60 segundos, estilo cinematic"*
- *"Crie o pacote e abra a pasta"*

Depois: gere as imagens com *"gere as imagens do pacote"* (tool `gerar_imagem`),
edite no CapCut seguindo o `checklist_capcut.md` e publique.

### Modo B — Lumen automático (após configurar as 2 chaves)

O Lumen roda como serviço na porta 3456 e o Samuel o controla:

**Iniciar o serviço:**
- *"Inicia o YouTube Automation Agent"*

**Configurar estratégia do canal (1ª vez):**
- *"Salva a estratégia do canal: objetivo crescer canal de curiosidades, audiência Brasil, pilares mistério história e tecnologia, 3 vídeos por semana, formato lista, duração curta"*

**Produzir vídeo completo (roteiro → narração → imagem → thumbnail → SEO):**
- *"Gera um vídeo sobre [tópico]"*
- *"Mostra o status da geração"*

**Modo autônomo (Lumen decide e produz sozinho):**
- *"Ativa o operador autônomo do canal"*
- *"Qual o status do operador?"*

**Publicar:**
- *"Mostra a fila de revisão"* → *"Aprova o conteúdo [id]"* → *"Agenda o vídeo para amanhã às 15h"*

### Modo C — Pipeline híbrido (recomendado para canal dark)

1. Ideias com `canal_dark_gerar_ideias` (Samuel, instantâneo)
2. Pacote de produção com `canal_dark_criar_pacote_video` (Samuel, instantâneo)
3. Você edita no CapCut (ou pede *"gera as imagens"* antes)
4. Upload/agendamento via Lumen (`youtube_agent_manage`) — precisa do OAuth
5. Métricas: *"Mostra as métricas do meu canal dos últimos 7 dias"*

### ⏰ Rotina diária automática (canal dark)

Motor de agendamentos agora ATIVO no servidor (estava desligado — lembretes não disparavam!).

**Ativar com uma frase:**
- *"Agende a rotina do canal dark todo dia às 9h, nicho misterios do oceano"*

Isso cria um agendamento com `acao_tool: canal_dark_rotina_diaria` que todo dia às 9h:
1. Gera a ideia do dia **sem repetir temas já usados** (lê as pastas de pacotes anteriores)
2. Cria o pacote de produção completo
3. Notifica você com o tema escolhido

Também roda manual: *"executa a rotina do canal dark"*. Ângulos rotacionam durante a semana
(história esquecida, o que ninguém te conta, o erro que todo mundo comete...).

---

## 🔍 Verificar se está tudo certo

Fale: *"Verifica o status do YouTube Automation Agent"*

Ou direto no terminal:
```bash
cd youtube-automation-agent
npm start          # inicia na porta 3456
npm test           # roda os testes
```

Status no navegador: http://localhost:3456 (dashboard do Lumen)

## ⚠️ Notas de custo

| Recurso | Custo zero (padrão) | Upgrade |
|---|---|---|
| Roteiro/títulos/SEO | Gemini free tier | OpenRouter pago |
| Narração | TTS do Windows | ElevenLabs |
| Vídeo | Slideshow ffmpeg + imagens IA | Seedance/MiniMax/Kling (pago) |
| Thumbnail | Gemini image free | Replicate |

Os padrões do `.env` já são todos custo zero. Vídeo gerado por IA é opcional
(`VIDEO_PROVIDER` comentado → slideshow).
