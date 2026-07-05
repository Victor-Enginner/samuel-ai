---
description: Revisa um diff/arquivo em busca de bugs e melhorias, sem editar
argument-hint: <diff, arquivo ou "as mudanças atuais">
---

# Revisar código

Revisar: **$ARGUMENTS**

## 1. Contexto primeiro
- Leia o diff/arquivo e o suficiente do redor pra entender a intenção. Revise o que MUDOU, não o projeto inteiro.

## 2. Procure, nesta ordem de prioridade
1. **Corretude:** bugs, casos-limite não tratados, off-by-one, null/undefined, `await` esquecido, race conditions.
2. **Segurança:** entrada não validada, segredo exposto, injeção, permissão faltando.
3. **Quebra de contrato:** mudou comportamento/saída que outra parte do sistema espera?
4. **Simplificação:** duplicação, código morto, algo que o projeto já resolve em outro lugar.

## 3. Regras
- NÃO edite nada. Só aponte. (Quem corrige é o `/corrigir-bug` ou `/refatorar`.)
- Cada achado precisa de: `arquivo:linha` + por que é problema + sugestão concreta.
- Separe "tem que corrigir" de "seria bom". Não invente problema pra encher relatório — se está bom, diga que está bom.

## 4. Responda com
- Lista priorizada: 🔴 corrigir / 🟡 considerar / 🟢 ok.
- Para cada 🔴: local, risco e fix sugerido.
- Veredito final: pode seguir, ou precisa de ajuste antes?
