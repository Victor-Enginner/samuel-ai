# Sprint 0 — Baseline de segurança e prontidão

Data de fechamento: 16/07/2026

## Resultado de negócio

O Samuel deixou de confiar apenas no fato de estar instalado no computador. A interface e as APIs agora exigem uma sessão local válida, o acesso pela rede fica bloqueado por padrão e entradas excessivas são recusadas antes de consumir recursos do assistente.

Esta sprint prepara a base para integrar serviços externos, incluindo a Agnes AI, sem colocar chaves, arquivos gerados ou ações administrativas em endpoints abertos.

## Entregas concluídas

- [x] Restringir HTTP e HTTPS a `127.0.0.1` por padrão.
- [x] Exigir ativação explícita para acesso pela rede local.
- [x] Criar autenticação local com código de acesso e cookie `HttpOnly`.
- [x] Exigir autenticação em todas as rotas `/api/*`.
- [x] Manter `/health` público, sem revelar providers, tools ou configurações.
- [x] Aplicar CORS por lista exata de origens, sem wildcard.
- [x] Aplicar headers de segurança e Content Security Policy.
- [x] Proteger WebSocket por origem, autenticação e limite de mensagens.
- [x] Limitar JSON, uploads, payload WebSocket e tempo de leitura.
- [x] Aplicar rate limiting geral e limites reforçados em operações sensíveis.
- [x] Validar uploads de clonagem de voz como WAV.
- [x] Impedir leitura de arquivos fora da pasta pública.
- [x] Ocultar tokens e chaves em logs estruturados.
- [x] Atualizar e alinhar `.env` e `.env.example`.
- [x] Migrar o runtime de embeddings para `@huggingface/transformers`.
- [x] Remover vulnerabilidades conhecidas das dependências de produção.
- [x] Criar testes automatizados unitários e de integração para a baseline.

## Fluxo de acesso

1. O Samuel inicia somente no computador local.
2. Se não existir um token fixo, um código temporário é criado em memória.
3. O terminal mostra uma URL protegida contendo o código no fragmento.
4. O navegador troca o código por uma sessão `HttpOnly` e remove o fragmento da URL.
5. API e WebSocket passam a aceitar apenas a sessão autenticada.

O código não é salvo no histórico HTTP e não fica disponível para JavaScript depois da troca.

## Variáveis de segurança

| Variável | Padrão | Finalidade |
|---|---:|---|
| `SAMUEL_BIND_HOST` | `127.0.0.1` | Interface de rede usada pelo servidor |
| `SAMUEL_ALLOW_LAN` | `false` | Autoriza bind fora do loopback |
| `SAMUEL_LOCAL_AUTH_TOKEN` | gerado no boot | Código estável opcional para acesso local |
| `SAMUEL_ALLOWED_ORIGINS` | vazio | Origens adicionais, separadas por vírgula |
| `SAMUEL_JSON_BODY_LIMIT_KB` | `256` | Tamanho máximo de JSON |
| `SAMUEL_UPLOAD_LIMIT_MB` | `10` | Tamanho máximo de upload |
| `SAMUEL_WS_MAX_PAYLOAD_KB` | `1024` | Tamanho máximo de mensagem WebSocket |

## Critérios de aceite verificados

- [x] Requisição de API sem sessão retorna `401`.
- [x] Origem não autorizada retorna `403`.
- [x] Bootstrap válido cria cookie `HttpOnly` e `SameSite=Strict`.
- [x] Payload acima do limite retorna `413`.
- [x] WebSocket sem sessão ou com origem inválida é recusado.
- [x] WebSocket válido completa o upgrade com `101`.
- [x] Arquivos estáticos recebem CSP e proteção contra iframe.
- [x] Contratos das 44 tools carregadas continuam válidos.
- [x] `npm audit --omit=dev` retorna zero vulnerabilidades.
- [x] Testes dedicados da Sprint 0 passam em servidor real isolado.

## Evidências de validação

| Gate | Resultado |
|---|---|
| Testes de segurança | 2/2 arquivos aprovados |
| Contratos de tools, anti-hijack e diagnóstico | 3/3 arquivos aprovados |
| Regressão Node completa | 17/20 arquivos aprovados |
| Dependências de produção | 0 vulnerabilidades conhecidas |
| Sintaxe dos arquivos alterados | aprovada |

As três falhas da regressão completa dependem de um Ollama local ativo. No fechamento da sprint, o daemon local recusava conexão. Groq, Gemini, OpenRouter e Mistral responderam normalmente em chamadas mínimas. A indisponibilidade do Ollama é um risco operacional já existente e não foi causada pelas mudanças desta sprint.

## Riscos residuais e próximos gates

- [ ] Restaurar o Ollama e repetir `p1_rolling_summary`, `p2_query_rewrite` e `p3_tool_calling`.
- [ ] Definir `SAMUEL_LOCAL_AUTH_TOKEN` persistente antes de habilitar acesso LAN.
- [ ] Configurar HTTPS confiável ou reverse proxy antes de qualquer exposição externa.
- [ ] Implementar o adapter Agnes apenas no backend, sem expor a chave ao navegador.
- [ ] Adicionar quota, custo estimado, idempotência e retenção antes de liberar geração de mídia.

## Comandos de verificação

```text
npm run test:security
npm run audit:security
npm test
```

## Regra para a próxima sprint

A integração Agnes só deve começar depois de confirmar, pela documentação oficial ou pelo suporte do fornecedor, os endpoints disponíveis, o método de autenticação, os modelos de imagem e vídeo, o fluxo assíncrono de jobs, os limites de uso e os termos de armazenamento do conteúdo.
