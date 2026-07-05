---
description: Refatora código com segurança, sem mudar comportamento
argument-hint: <arquivo/função/trecho> + objetivo (ex "extrair função de src/pipeline/execution.js")
---

# Refatorar

Tarefa: refatorar — **$ARGUMENTS**

## 1. Antes de mexer (obrigatório)
- Leia o código alvo e tudo que o chama/usa. Mapeie o comportamento atual (entradas → saídas → efeitos).
- Confirme se há testes cobrindo. Se NÃO houver, diga isso antes — refatorar sem rede é arriscado.

## 2. Regra de ouro
- **Comportamento idêntico.** Refatoração muda como o código é escrito, nunca o que ele faz. Nada de "já que estou aqui": sem feature nova, sem mudar API pública.
- Escopo cirúrgico: só o trecho pedido. Não toque em arquivos não relacionados.
- Preserve nomes e assinaturas públicas — a menos que o objetivo seja exatamente mudá-los.

## 3. Faça em passos pequenos
- Uma transformação por vez (extrair função, renomear, remover duplicação...).
- Mantenha o código funcionando entre cada passo.

## 4. Pronto quando
- Verificação: rode testes + lint/typecheck. Tudo verde, MESMO comportamento.
- Sem testes? Descreva exatamente como verificou que nada mudou.

## 5. Responda com
- O que mudou e por que ficou melhor (legibilidade / duplicação / complexidade).
- A prova de que o comportamento é o mesmo (testes/verificação).
- O que deixou intacto de propósito.
