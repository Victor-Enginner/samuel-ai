# 🧠 Samuel AI

**Assistente de IA local, 100% gratuito, em português.**

Roda no seu PC. Lembra de você. Aprende habilidades novas. Age no seu sistema.

---

## ✅ Pré-requisitos

- **Node.js 20+** — baixe em [nodejs.org](https://nodejs.org) (botão verde LTS)
- **Uma chave Groq gratuita** — [console.groq.com](https://console.groq.com) (login com Google, sem cartão)

---

## 🚀 Como instalar

1. Abra a pasta `samuel-ai` no terminal
2. Double-click em **`install.bat`**
3. Cole sua chave Groq quando pedir
4. Double-click em **`start.bat`**
5. Abra a URL protegida que aparece no terminal

Na primeira abertura, a URL contém um código temporário depois de `#access_token=`.
Ele é trocado por uma sessão protegida e removido automaticamente do endereço.

---

## 🔐 Segurança local

- O Samuel aceita conexões somente deste computador por padrão (`127.0.0.1`).
- Todas as APIs e conexões WebSocket exigem uma sessão autenticada.
- O código de acesso muda a cada início, a menos que `SAMUEL_LOCAL_AUTH_TOKEN` seja definido.
- Acesso pela rede local fica desligado até `SAMUEL_ALLOW_LAN=true` ser configurado.
- Ao liberar a rede, configure também `SAMUEL_BIND_HOST`, `SAMUEL_ALLOWED_ORIGINS` e um token longo.
- Instalação de skills, memória, voz e operações administrativas usam a mesma proteção.

Não publique a porta do Samuel na internet e não compartilhe o código de acesso.

---

## 💬 Comandos para testar

```
# Informações básicas
"que horas são"
"qual a data de hoje"
"quem é você"

# Abrir aplicativos
"abre a calculadora"
"abre o notepad"
"abre o chrome"
"abre o vscode"

# Navegar na web
"abre o youtube"
"pesquisa pizza no ifood"
"pesquisa Node.js no google"

# Memória
"salva: meu CEP é 01310-100"
"qual meu CEP?"
"salva: meu provedor é NET 200mb"

# Skills (Auto-Evolução ✨)
"quais skills você tem?"
"cria uma skill que tira screenshot da tela"
"cria uma skill que mostra o uso de CPU"
"remove a skill screenshot"

# Imagem e vídeo
"gere uma imagem 16:9 de um carro futurista em São Paulo"
"crie um vídeo de 5 segundos com uma câmera se aproximando do produto"
"consulte o vídeo video_SEU_IDENTIFICADOR"
```

---

## 🔧 Configuração (.env)

Abra o arquivo `.env` para configurar:

| Variável | Descrição | Padrão |
|----------|-----------|--------|
| `LLM_API_KEY` | Chave do Groq | — |
| `LLM_MODEL` | Modelo LLM | llama-3.3-70b-versatile |
| `PERSONA` | Personalidade | amigavel |
| `PORT` | Porta do servidor | 5070 |
| `SAMUEL_BIND_HOST` | Interface de rede autorizada | 127.0.0.1 |
| `SAMUEL_ALLOW_LAN` | Libera acesso pela rede local | false |
| `SAMUEL_LOCAL_AUTH_TOKEN` | Código fixo opcional | gerado no início |
| `SAMUEL_ALLOWED_ORIGINS` | Interfaces web permitidas | localhost |
| `ROUTING_MODE` | Rota estrita: cloud, local ou hybrid | cloud |
| `LLM_TOTAL_DEADLINE_MS` | Limite total da cadeia cloud | 30000 |
| `LLM_PROVIDER_TIMEOUT_MS` | Limite por provider cloud | 10000 |
| `LLM_LOCAL_DEADLINE_MS` | Limite total da cadeia local | 180000 |
| `LLM_PROVIDER_RATES_USD_JSON` | Tarifas opcionais para estimar custos | {} |
| `LLM_DAILY_BUDGET_USD` | Alerta de orçamento diário; 0 desativa | 0 |
| `LLM_MONTHLY_BUDGET_USD` | Alerta de orçamento mensal; 0 desativa | 0 |
| `AGNES_ENABLED` | Ativa geração de mídia pela Agnes | false |
| `AGNES_API_KEY` | Chave criada na plataforma Agnes | — |
| `AGNES_IMAGE_MODEL` | Modelo de imagem | agnes-image-2.1-flash |
| `AGNES_VIDEO_MODEL` | Modelo de vídeo | agnes-video-v2.0 |
| `ASSISTANT_NAME` | Nome do assistente | Samuel |

**Personas disponíveis:** `formal` · `amigavel` · `direto`

Para ativar a Agnes, crie uma chave em [platform.agnes-ai.com](https://platform.agnes-ai.com/), preencha `AGNES_API_KEY`, altere `AGNES_ENABLED=true` e reinicie o Samuel. A chave fica somente no backend. Sem ela, imagens continuam usando o modo alternativo; vídeos pela Agnes permanecem indisponíveis.

O desenho completo de fallback, timeout, circuit breaker e cancelamento está em [docs/SPRINT_2A_ROUTER_RESILIENT.md](docs/SPRINT_2A_ROUTER_RESILIENT.md).
O painel de saúde, uso e orçamento está documentado em [docs/SPRINT_2B_LLM_OBSERVABILITY.md](docs/SPRINT_2B_LLM_OBSERVABILITY.md).

---

## 🆓 Providers gratuitos

| Provider | Modelo | Como obter |
|----------|--------|-----------|
| **Groq** (recomendado) | llama-3.3-70b-versatile | [console.groq.com](https://console.groq.com) |
| **Gemini** (fallback) | gemini-2.5-flash | [aistudio.google.com](https://aistudio.google.com) |
| **Ollama** (offline) | llama3.2, qwen2.5 | [ollama.com](https://ollama.com) |

---

## 📁 Estrutura do projeto

```
samuel-ai/
├── src/
│   ├── server.js          # Servidor principal
│   ├── pipeline/          # Pipeline cognitivo em estágios
│   ├── memory/            # Memória persistente (SQLite)
│   ├── llm/               # Roteador de LLM com fallback
│   ├── tools/
│   │   ├── native/        # Tools embutidas
│   │   └── user-tools/    # Suas skills criadas ✨
│   └── personas/          # Personalidades
├── public/                # Interface web
├── data/                  # Banco de dados local
├── .env                   # Suas chaves (nunca no git!)
└── config.json            # Configurações
```

---

## 🧠 Inspirações

- [Kerneo Lite](https://github.com/vjdanilocoimbra/Kerneo) — arquitetura de agentes locais (MIT)
- [OpenJarvis](https://github.com/open-jarvis/OpenJarvis) — primitivas de agentes on-device (Stanford)
- Livro: *Kerneo: Engenharia de Agentes Locais* — Danilo Coimbra, 2025

---

## 📜 Licença

MIT — use, modifique, compartilhe.
