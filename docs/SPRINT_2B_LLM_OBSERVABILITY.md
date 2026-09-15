# Sprint 2B — Observabilidade, uso e orçamento de IA

## Resultado de negócio

O Samuel passa a mostrar quais serviços estão disponíveis, quantas tentativas e respostas ocorreram, quanto texto foi processado, o tempo médio e o custo conhecido. Isso permite detectar instabilidade, acompanhar consumo e configurar alertas de orçamento sem interromper o atendimento.

## Entregáveis

- [x] Ledger persistente por serviço e por dia.
- [x] Totais de hoje e do mês.
- [x] Retenção automática de 62 dias.
- [x] Tokens reais quando informados pela API.
- [x] Estimativa marcada para respostas sem contagem oficial, incluindo streaming.
- [x] Custo zero conhecido para modelos locais e rotas OpenRouter `free`.
- [x] Tarifas opcionais configuráveis para os demais serviços.
- [x] Alertas aos 80% e 100% dos limites diário e mensal.
- [x] Persistência no SQLite existente.
- [x] Ampliação autenticada de `/api/providers`.
- [x] Aba “IA” na interface principal.
- [x] Atualização automática a cada 10 segundos enquanto a aba estiver aberta.
- [x] Chip do modelo abre diretamente o painel.
- [x] Testes de agregação, custo, alertas, retenção e restauração.

## Arquitetura

```text
Chamada LLM
   ↓
Router registra sucesso/falha + tempo
   ↓
Contagem oficial da API ou estimativa local
   ↓
Ledger agregado por dia e serviço
   ↓
SQLite (router_usage_ledger)
   ↓
/api/providers autenticado
   ↓
Aba IA
```

O ledger nunca recebe prompt, resposta, API key, nome de usuário ou conteúdo de ferramentas. Apenas números agregados e identificadores internos de serviço são persistidos.

## Métricas

| Campo | Significado |
|---|---|
| `calls` | Tentativas realizadas, incluindo falhas |
| `responses` | Respostas concluídas |
| `failures` | Tentativas sem resposta válida |
| `inputTokens` | Volume enviado, oficial ou estimado |
| `outputTokens` | Volume recebido, oficial ou estimado |
| `avgLatencyMs` | Tempo médio das respostas concluídas |
| `costUsd` | Custo calculado somente quando a tarifa é conhecida |
| `unpricedResponses` | Respostas cujo custo não pôde ser calculado |

## Variáveis globais

```dotenv
LLM_PROVIDER_RATES_USD_JSON={}
LLM_DAILY_BUDGET_USD=0
LLM_MONTHLY_BUDGET_USD=0
```

Exemplo de tarifas em US$ por um milhão de tokens:

```dotenv
LLM_PROVIDER_RATES_USD_JSON={"mistral":{"input":0.1,"output":0.3},"gemini":{"input":0.2,"output":0.6}}
```

Use valores do seu plano contratado. Tarifas de mercado mudam; por isso o Samuel não inventa preços para Groq, Gemini, Mistral, OpenAI ou Hugging Face.

`0` desativa o respectivo limite. Nesta sprint os limites geram alertas e não bloqueiam chamadas. Alterações exigem reiniciar o Samuel.

## Regras de orçamento

1. O percentual usa apenas custos com tarifa conhecida.
2. Cobertura parcial é indicada claramente na interface.
3. Um aviso é emitido aos 80% e outro aos 100%, uma vez por dia ou mês.
4. O roteador continua respondendo mesmo após o limite; bloqueio automático não faz parte desta sprint.
5. Modelos locais e rotas explicitamente gratuitas contam como custo conhecido igual a zero.

## Checklist de entrega

- [x] Configuração sem chaves expostas.
- [x] Endpoint protegido pela autenticação existente.
- [x] Interface sem jargão de infraestrutura.
- [x] Estado vazio tratado.
- [x] Custos parciais sinalizados.
- [x] Layout responsivo.
- [x] Persistência limitada e sanitizada.
- [x] Regressão da Sprint 2A preservada.

## Próxima evolução recomendada

- [ ] Sprint 3A: ativação controlada da Agnes e diagnóstico real de imagem/vídeo.
- [ ] Sprint 3B: fila persistente de geração de mídia, progresso e reprocessamento.
- [ ] Política opcional de bloqueio ou preferência por rotas gratuitas ao atingir orçamento.
