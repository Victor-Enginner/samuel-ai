---
inclusion: always
---

# Samuel AI — Contexto do Projeto

## O que é
Assistente de IA local, 100% gratuito, em português (PT-BR), rodando no Windows do usuário.
Combina arquitetura do Kerneo (Danilo Coimbra) com primitivas do OpenJarvis (Stanford).

## Regras absolutas do projeto
1. **TUDO GRATUITO** — nenhum provider pago, nenhuma dependência com custo
2. **LOCAL-FIRST** — dados ficam no PC, SQLite local, sem cloud obrigatória
3. **PT-BR nativo** — todo output, comentários de código, docs em português
4. **Sem framework pesado** — Node.js puro, HTML/CSS/JS vanilla, zero build step
5. **Windows primeiro** — o usuário usa Windows, todos os scripts são .bat / PowerShell

## Stack técnica
- **Backend:** Node.js 20+ (HTTP + WebSocket nativos, sem Express)
- **LLM:** Groq free tier (llama-3.3-70b-versatile) como padrão, Gemini free como fallback
- **Banco:** SQLite via better-sqlite3 (local, zero config)
- **Voz:** Web Speech API nativa do navegador (PT-BR, grátis)
- **Frontend:** HTML/CSS/JS puro (sem React, Vue, Angular, etc.)

## Provider LLM preferido (GRATUITO)
- Groq: https://console.groq.com — login com Google — sem cartão
- Modelo: llama-3.3-70b-versatile
- Fallback: Gemini 2.5 Flash (aistudio.google.com)
- Fallback offline: Ollama local

## Pasta do projeto
C:\Users\Victor Ads\Desktop\jarvis samuel\samuel-ai\

## Nome do assistente
Samuel (não Kerneo, não Jarvis — este é o projeto do Victor)
