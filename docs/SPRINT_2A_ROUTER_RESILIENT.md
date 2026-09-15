# Sprint 2A — Router resiliente e operação sem Ollama

## Resultado de negócio

O Samuel continua respondendo quando o Ollama está desligado e troca automaticamente de provider quando uma API fica lenta, indisponível ou sem cota. O usuário pode acompanhar a troca na interface e interromper uma geração em andamento sem manter consumo oculto em segundo plano.

## Entregáveis concluídos

- [x] Tornar `ROUTING_MODE=cloud` estrito: nenhuma tentativa local.
- [x] Tornar `ROUTING_MODE=local` estrito: nenhum envio à nuvem.
- [x] Manter `hybrid` como modo de fallback entre cloud e local.
- [x] Priorizar providers validados: Groq, Gemini, Mistral e OpenRouter Free Router.
- [x] Colocar Hugging Face nas cadeias compatíveis como fallback tardio.
- [x] Aplicar timeout individual por provider.
- [x] Aplicar deadline total à cadeia de fallback.
- [x] Ampliar circuit breaker para timeout, rede, cota, autenticação e modelo inválido.
- [x] Persistir saúde e cooldown no SQLite entre reinicializações.
- [x] Enviar progresso do roteamento para a interface em linguagem simples.
- [x] Transformar o botão Enviar em Parar durante a geração.
- [x] Propagar cancelamento até a requisição HTTP ativa.
- [x] Cobrir timeout, fallback, deadline, cancelamento e backoff com testes automatizados.

## Rotas iniciais no modo cloud

| Perfil | Prioridade inicial |
|---|---|
| Conversa rápida | Groq → Mistral → Gemini → OpenRouter Free |
| Ferramentas | Groq Large → Mistral → Gemini → OpenRouter Free |
| Tarefas complexas | Groq Large → Gemini → Mistral → OpenRouter Free |
| Código | Groq Large → Gemini → Mistral → OpenRouter Free |
| Visão | Groq Vision → Gemini |

A ordem pode mudar automaticamente dentro da rota conforme o histórico de sucesso e latência medido pelo Samuel. Providers em cooldown são pulados.

## Variáveis globais

```dotenv
ROUTING_MODE=cloud
LLM_TOTAL_DEADLINE_MS=30000
LLM_PROVIDER_TIMEOUT_MS=10000
LLM_LOCAL_DEADLINE_MS=180000
LLM_LOCAL_PROVIDER_TIMEOUT_MS=120000
FORCE_OFFLINE=false
```

- `cloud`: somente APIs cloud; funciona com Ollama desligado.
- `local`: somente Ollama/Odysseus; não envia conteúdo à nuvem.
- `hybrid`: permite fallback entre os dois grupos.
- `FORCE_OFFLINE=true`: trava temporariamente a operação em providers locais.

Alterações nessas variáveis exigem reiniciar o Samuel.

## Regras de operação

1. Nunca registrar API keys em logs, eventos ou respostas.
2. Cancelamento do usuário deve encerrar a tentativa ativa e não iniciar outro fallback.
3. Depois que um stream já enviou texto, não misturar a continuação de outro modelo.
4. Falhas de autenticação e modelo inválido recebem cooldown maior para evitar chamadas repetidas sem chance de sucesso.
5. O deadline total prevalece sobre a soma dos timeouts individuais.
6. O modo local é a opção de privacidade; o modo cloud é a opção de disponibilidade sem Ollama.

## Verificação

```text
npm run test:router
node tests/sprint11_voice_operational.test.mjs
npm test
```

O endpoint autenticado `/api/providers` expõe disponibilidade, saúde, cooldown, última resposta e recursos de cada provider sem expor credenciais.

## Próxima evolução recomendada

- [x] Dashboard visual de saúde, latência, uso e custo por provider (Sprint 2B).
- [x] Política de alerta de orçamento diário e mensal (Sprint 2B).
- [ ] Seleção por capacidade declarada (`text`, `vision`, `tools`, `long-context`).
- [ ] Fila de tarefas longas para imagem e vídeo, separada do chat.
- [ ] Aprovação humana real para ações destrutivas antes da execução.
