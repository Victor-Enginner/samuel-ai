# Sprint 3A — Ativação controlada da Agnes

## Resultado de negócio

O Samuel pode validar a conexão com a Agnes sem criar mídia e só executa smoke tests reais quando duas confirmações estão presentes. A chave permanece exclusivamente no servidor.

## Fluxo operacional

1. Validar gateway e credencial sem gerar imagem ou vídeo:

   `npm run diagnose:agnes`

2. Se o diagnóstico confirmar a credencial, definir `AGNES_ENABLED=true` e reiniciar o Samuel.

3. Para um teste real deliberado, ativar temporariamente `AGNES_SMOKE_TESTS_ENABLED=true` e executar:

   `npm run smoke:agnes`

4. Após o teste, retornar `AGNES_SMOKE_TESTS_ENABLED=false`.

## Proteções

- O diagnóstico consulta um identificador inexistente e considera o `404` documentado pela Agnes como evidência de gateway e autenticação válidos; não cria uma tarefa.
- Status `401` é apresentado como credencial recusada, sem reproduzir mensagens que possam conter dados sensíveis.
- URLs de mídia precisam usar HTTPS.
- Criação de imagem e vídeo não possui retry automático.
- O timeout do executor envia cancelamento à requisição externa e à espera assíncrona.
- O script exige a variável de ambiente e o argumento explícito de confirmação para criar mídia.

## Contratos validados em 17/07/2026

- Base URL: `https://apihub.agnes-ai.com`
- Imagem: `POST /v1/images/generations`, modelo `agnes-image-2.1-flash`
- Vídeo: `POST /v1/videos`, modelo `agnes-video-v2.0`
- Consulta recomendada: `GET /agnesapi?video_id=<VIDEO_ID>`
- Compatibilidade observada no smoke test: quando a API devolver `task_...` no campo `video_id`, o Samuel usa a consulta legada `GET /v1/videos/<TASK_ID>` e não cria outra tarefa.
- No endpoint legado, a URL concluída pode vir em `metadata.url`; o adapter normaliza esse formato para a mesma resposta interna usada por `url`.
- Preço promocional informado pela documentação nessa data: US$ 0 por imagem e US$ 0 por segundo de vídeo. O preço pode mudar; a confirmação operacional continua obrigatória.

## Critérios de aceite

- [ ] Diagnóstico real confirma ou recusa a credencial sem gerar mídia.
- [ ] Agnes é ativada somente após diagnóstico aprovado.
- [ ] Imagem 1K real retorna URL HTTPS.
- [ ] Vídeo curto real conclui e retorna URL HTTPS.
- [ ] Trava de smoke test volta a `false`.
- [ ] Testes Agnes e regressão completa passam.
