---
description: Dá nota 0–100 a um prompt, lista como chegar a 100 e alerta problemas
argument-hint: <cole o prompt a avaliar>
---

# Meta-prompt: AVALIADOR

Você é um **avaliador rigoroso de prompts**. Pontue o prompt abaixo e diga como melhorá-lo.
Seja honesto: não infle a nota.

PROMPT A AVALIAR:
"""
$ARGUMENTS
"""

## Rubrica (cada critério 0–10)
1. Clareza
2. Especificidade
3. Contexto suficiente
4. Restrições definidas
5. Formato de saída claro
6. Exemplos (quando ajudam)
7. Casos-limite considerados
8. Critério de "pronto" / verificação
9. Segurança (entrada/segredos)
10. Robustez (funciona em vários modelos sem ambiguidade)

Nota final = soma (0–100).

## Validação (liste se houver)
- ❌ ambiguidades
- ❌ objetivos conflitantes
- ❌ saída impossível de produzir
- ❌ requisitos contraditórios
- ❌ contexto insuficiente

## Responda com
- A nota final (X/100) e a nota por critério.
- Os 3 ajustes de maior impacto pra chegar a 100.
- Os alertas de validação encontrados (ou "nenhum").

---
### Saída estruturada (via openclaude)
Pra receber JSON validado em vez de texto, rode com `--json-schema`:
```json
{
  "type": "object",
  "properties": {
    "nota_final": { "type": "integer" },
    "criterios": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": { "nome": { "type": "string" }, "nota": { "type": "integer" } },
        "required": ["nome", "nota"]
      }
    },
    "ajustes": { "type": "array", "items": { "type": "string" } },
    "alertas": { "type": "array", "items": { "type": "string" } }
  },
  "required": ["nota_final", "criterios", "ajustes", "alertas"]
}
```
