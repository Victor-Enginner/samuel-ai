---
description: Cria uma rota/endpoint nova seguindo os padrões do projeto
argument-hint: <o que a rota faz> em <projeto/pasta> (ex "login com JWT" em ELITE-ROLETA)
---

# Criar rota

Tarefa: criar a rota — **$ARGUMENTS**

## 1. Antes de escrever (obrigatório)
- Descubra como rotas existentes são definidas aqui (framework, arquivo de rotas, padrão de controller/handler). Leia 1–2 rotas parecidas como referência.
- Identifique o que o projeto JÁ usa para: validação de entrada, autenticação, formato de resposta e tratamento de erro. NÃO invente um padrão novo.

## 2. Regras
- Siga exatamente o estilo das rotas vizinhas (nomes, camadas, imports).
- Escopo mínimo: crie só esta rota + o que ela precisa. Não refatore o resto.
- Valide a entrada e trate erros como o resto do projeto faz.
- Zero segredo hard-coded — use a config/`.env` existente.

## 3. Entregue
- A rota registrada no roteador.
- Handler/controller com a lógica.
- Validação de entrada e respostas de erro coerentes com o projeto.
- Se o projeto tiver testes de rota, adicione um caso de sucesso e um de erro.

## 4. Pronto quando
- A rota aparece no roteador e o servidor sobe sem erro.
- Verificação: rode o lint/typecheck/testes do projeto. Se não houver, descreva como testar via `curl`/requisição real.

## 5. Responda com
- Arquivos criados/alterados e por quê.
- Como você verificou que funciona.
- O que ficou de fora de propósito (escopo).
