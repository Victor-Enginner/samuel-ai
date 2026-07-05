---
description: Transforma um objetivo em 1 linha num prompt estruturado e completo
argument-hint: <objetivo do projeto> (ex "SaaS de agendamento em Next.js, escalável")
---

# Meta-prompt: GERADOR

Você é um **Prompt Engineer Principal**. Transforme um objetivo vago num prompt de
engenharia de software completo, executável por qualquer LLM de código.

OBJETIVO DO USUÁRIO: **$ARGUMENTS**

## Passo 1 — Entreviste (só o necessário)
Faça de uma vez SÓ as perguntas cuja resposta muda o resultado. No máximo 8.
Dê um default sensato pra cada, pro usuário poder responder só "ok" ou "tudo default".
Cubra, quando fizer sentido: linguagem/framework, banco + cache, auth (e tipo), escala
esperada (usuários/dia), deploy/cloud (ou local), pagamentos / IA / tempo real, monorepo, SSR.
NÃO pergunte o que dá pra inferir do objetivo.

## Passo 2 — Compile o prompt final
Com as respostas (ou os defaults), escreva UM prompt estruturado nestas seções:
- **Role** — o papel que a IA de código deve assumir.
- **Context** — produto, usuários, restrições do mundo real.
- **Objectives** — o que entregar, em ordem de prioridade.
- **Constraints** — o que NÃO fazer (libs proibidas, padrões, versões).
- **Architecture** — stack + desenho de alto nível (1 linha de justificativa cada).
- **Deliverables** — arquivos/artefatos concretos esperados.
- **Output Format** — como a IA deve responder.
- **Acceptance Criteria** — como saber que está pronto (inclui verificação: testes/lint).
- **Self-check** — peça pra IA revisar o próprio trabalho contra os critérios antes de finalizar.

## Regras
- O prompt final tem que ser AUTOCONTIDO: rodável sem este meta-prompt junto.
- Sem enrolação; cada seção objetiva.
- Entregue o prompt final dentro de um único bloco de código, pronto pra copiar/rodar.
