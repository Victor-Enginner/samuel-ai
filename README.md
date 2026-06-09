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
5. Acesse **http://localhost:5070**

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
| `ASSISTANT_NAME` | Nome do assistente | Samuel |

**Personas disponíveis:** `formal` · `amigavel` · `direto`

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
│   ├── pipeline/          # 8 estágios cognitivos
│   ├── memory/            # Memória persistente (SQLite)
│   ├── llm/               # Roteador de LLM com fallback
│   ├── tools/
│   │   ├── native/        # 10 tools embutidas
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
