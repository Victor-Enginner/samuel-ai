# Sprint 1 — Integração de mídia com Agnes AI

Data de fechamento técnico: 16/07/2026

## Resultado de negócio

O Samuel agora possui um caminho integrado para gerar imagens e solicitar vídeos pela Agnes AI diretamente na conversa. Imagens prontas e vídeos concluídos podem ser exibidos na interface, enquanto vídeos em produção devolvem um identificador que permite consultar o andamento sem bloquear a conversa.

A integração fica desligada até que o proprietário configure uma chave. Isso permite publicar e testar o Samuel sem expor credenciais nem disparar consumo externo por acidente.

## Fontes oficiais verificadas

- Visão geral: https://agnes-ai.com/en/docs/overview
- Imagem 2.1 Flash: https://agnes-ai.com/en/docs/agnes-image-21-flash
- Vídeo V2.0: https://agnes-ai.com/en/docs/agnes-video-v20
- Plataforma e criação de chave: https://platform.agnes-ai.com/

## Contrato confirmado

### Imagem

- Endpoint: `POST https://apihub.agnes-ai.com/v1/images/generations`
- Modelo: `agnes-image-2.1-flash`
- Autenticação: `Authorization: Bearer <API_KEY>`
- Fluxos: text-to-image e image-to-image
- Qualidades: `1K`, `2K`, `3K`, `4K`
- Proporções: `1:1`, `3:4`, `4:3`, `16:9`, `9:16`, `2:3`, `3:2`, `21:9`
- Resultado adotado: URL HTTPS em `data[0].url`

### Vídeo

- Criação: `POST https://apihub.agnes-ai.com/v1/videos`
- Consulta recomendada: `GET https://apihub.agnes-ai.com/agnesapi?video_id=<ID>`
- Modelo: `agnes-video-v2.0`
- Fluxos: text-to-video e image-to-video
- Estados: `queued`, `in_progress`, `completed`, `failed`
- Limite documentado: até 441 frames, seguindo a regra `8n + 1`
- Resultado adotado: URL HTTPS no campo `url` quando o estado for `completed`

Os preços exibidos na documentação na data da auditoria estavam promocionalmente em zero, com preços padrão publicados de US$ 0,003 por imagem e US$ 0,005 por segundo de vídeo. Como preço é informação variável, o Samuel não presume gratuidade permanente.

## Arquitetura implementada

```text
Pedido do usuário
  -> seleção da tool
     -> gerar_imagem
        -> Agnes ativada: adapter Agnes
        -> Agnes desligada: fallback de imagem existente
     -> gerar_video
        -> criar job -> video_id
        -> consultar job -> progresso ou URL final
  -> pipeline normaliza mídia
  -> WebSocket envia mídia
  -> interface mostra imagem ou player de vídeo
```

## Segurança e controle de custo

- [x] Chave usada somente no backend.
- [x] Integração protegida por `AGNES_ENABLED`.
- [x] Nenhum segredo enviado para navegador, logs ou mensagens.
- [x] Apenas URLs de resultado HTTPS são aceitas.
- [x] URLs privadas e localhost são recusadas como imagem de referência.
- [x] Referências Base64 possuem limite local.
- [x] Criações externas usam uma única tentativa para evitar duplicidade.
- [x] Imagem e vídeo são classificados como operações sensíveis no catálogo.
- [x] Respostas de erro externas são limitadas e normalizadas.
- [x] O frontend valida a URL antes de criar a prévia.

## Variáveis

| Variável | Padrão | Finalidade |
|---|---:|---|
| `AGNES_ENABLED` | `false` | Ativa o provider |
| `AGNES_API_KEY` | vazio | Credencial da plataforma |
| `AGNES_BASE_URL` | `https://apihub.agnes-ai.com` | Gateway oficial |
| `AGNES_IMAGE_MODEL` | `agnes-image-2.1-flash` | Modelo de imagem |
| `AGNES_VIDEO_MODEL` | `agnes-video-v2.0` | Modelo de vídeo |
| `AGNES_TIMEOUT_MS` | `120000` | Limite de uma chamada |
| `AGNES_VIDEO_POLL_INTERVAL_MS` | `5000` | Intervalo de consulta |
| `AGNES_VIDEO_POLL_TIMEOUT_MS` | `600000` | Espera máxima opcional |

Todas exigem reinício do Samuel após alteração.

## Checklist da sprint

- [x] Confirmar documentação oficial e endpoints.
- [x] Criar adapter isolado para a Agnes.
- [x] Preservar o comportamento existente de geração de imagem.
- [x] Adicionar text-to-image e image-to-image.
- [x] Adicionar criação e consulta de vídeo assíncrono.
- [x] Impedir retry automático de criação externa.
- [x] Incluir vídeo no modo Canal Dark.
- [x] Entregar imagem e vídeo pelo pipeline e WebSocket.
- [x] Renderizar mídia com elementos seguros na interface.
- [x] Sincronizar `.env` e `.env.example`.
- [x] Criar testes contratuais sem consumo real.
- [ ] Executar smoke test real com uma chave do proprietário.

## Critérios de aceite

- `npm run test:agnes` deve passar sem acesso à API real.
- `npm run test:security` deve continuar passando.
- `tests/sprint4_tool_contracts.test.mjs` deve reconhecer todas as tools.
- Com Agnes desligada, a geração de imagem existente deve continuar funcionando.
- Com Agnes desligada, a geração de vídeo deve devolver instrução clara sem tentar a rede.
- Com uma chave válida, o smoke test real deve criar uma imagem e um vídeo curto, condicionado à autorização do proprietário para consumir a API.

## Decisão go/no-go

**GO para homologação com credencial.** O contrato técnico foi confirmado e implementado com testes simulados. A liberação para uso real permanece condicionada à criação/configuração da chave e a um smoke test controlado. Até esse gate, a Agnes continua desligada por padrão.
