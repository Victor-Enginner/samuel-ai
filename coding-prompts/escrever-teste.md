---
description: Escreve testes para um arquivo ou função existente
argument-hint: <arquivo ou função a testar> (ex src/llm/router.js)
---

# Escrever teste

Tarefa: escrever testes para — **$ARGUMENTS**

## 1. Antes de escrever (obrigatório)
- Leia o código alvo inteiro: o que faz, entradas, saídas e efeitos colaterais.
- Descubra o framework de teste do projeto e como os testes existentes são escritos (estrutura, mocks, nomes). Use o MESMO. Não traga um framework novo.

## 2. Regras
- Teste comportamento, não implementação. Cubra: caminho feliz, erros/exceções e casos-limite (vazio, nulo, valores extremos).
- Cada teste isolado e determinístico. Mocke I/O externo (rede, disco, LLM) do jeito que o projeto já faz.
- Não altere o código de produção. Se um teste revelar um bug, PARE e relate o bug antes de continuar.

## 3. Entregue
- Um arquivo de teste no lugar e na convenção do projeto.
- Nomes descritivos: o que entra → o que se espera.

## 4. Pronto quando
- Verificação: rode a suíte. Todos os testes novos passam e os antigos continuam passando.
- Cole a saída real do runner.

## 5. Responda com
- O que foi coberto (e o que você conscientemente não cobriu, e por quê).
- A saída do test runner.
- Qualquer bug encontrado no caminho.
