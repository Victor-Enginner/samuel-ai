---
description: Investiga a causa raiz de um bug e corrige com a menor mudança possível
argument-hint: <sintoma do bug> (ex "TTS corta a primeira palavra no modo imersão")
---

# Corrigir bug

Bug relatado: **$ARGUMENTS**

## 1. Reproduza e entenda ANTES de consertar (obrigatório)
- Reproduza o problema ou identifique exatamente o caminho de código que gera o sintoma.
- Ache a **causa raiz**, não o sintoma. Pergunte "por quê" até chegar na origem.
- NÃO comece a editar antes de saber por que acontece.

## 2. Regras
- A menor mudança que corrige a causa raiz. Sem refatoração oportunista no meio.
- Não esconda o sintoma (try/catch vazio, default que mascara) — corrija a origem.
- Se há várias causas possíveis, liste-as e diga qual você confirmou.

## 3. Entregue
- A correção mínima.
- Um teste de regressão que falha ANTES e passa DEPOIS (se o projeto tiver testes).

## 4. Pronto quando
- O cenário que reproduzia o bug agora funciona.
- Verificação: rode testes + o cenário original. Confirme que nada mais quebrou.

## 5. Responda com
- A causa raiz em 1–2 frases (o porquê real, não o sintoma).
- O que mudou e por que isso resolve.
- Como verificou (incluindo o teste de regressão).
