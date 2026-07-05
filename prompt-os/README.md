# Prompt OS — v0 (Samuel AI)

> Um **compilador de instruções**: transforma um objetivo em PT-BR num prompt estruturado,
> otimiza prompts fracos e dá nota neles. Roda em cima do `openclaude`.

## A virada: você não precisa construir o motor

O `openclaude` é o **Claude Code que fala qualquer LLM**. Metade do desenho de Prompt OS já existe como flag:

| Você ia construir       | openclaude já tem                       |
|-------------------------|-----------------------------------------|
| Execution Engine        | `openclaude -p "<prompt>"`              |
| Testing em vários modelos | `--provider X --model Y` (troca e roda) |
| Saída estruturada / Score | `--json-schema '{...}'`               |
| Agents                  | `--agents '{...}'`                      |
| Skills / comandos       | `/nome-da-skill`, CLAUDE.md             |
| Versioning              | `git`                                   |

Logo: o Prompt OS **não é um software novo gigante**. É uma pasta de prompts + 3 meta-prompts + o openclaude como motor.

## O que É o v0 (usável hoje)

3 **meta-prompts** — prompts que operam SOBRE prompts:

| Meta-prompt | Faz | Equivale ao seu desenho |
|---|---|---|
| [meta/gerador.md](meta/gerador.md)    | Objetivo em 1 linha → entrevista curta → prompt estruturado | Prompt Generator |
| [meta/otimizador.md](meta/otimizador.md) | Prompt fraco → prompt forte | Prompt Optimizer |
| [meta/avaliador.md](meta/avaliador.md)  | Prompt → nota 0–100 + como chegar a 100 + alertas | Prompt Scorer + Validator |

A **biblioteca** de prompts de tarefa fica em [../coding-prompts/](../coding-prompts/) (o seu "Prompt Library").
A **anatomia de 5 seções** de lá é o seu "Prompt DNA".

## Como usar hoje (com openclaude)

**Interativo (mais simples):** abra `openclaude`, cole o conteúdo do meta-prompt e, na sequência, seu objetivo/prompt.

**Headless (PowerShell):**
```powershell
$meta = Get-Content prompt-os/meta/gerador.md -Raw
openclaude -p "$meta`n`nOBJETIVO: SaaS de agendamento em Next.js, escalável"
```

**Testar o MESMO prompt em 2 modelos** (o sonho de "testing across models"):
```powershell
openclaude -p "<prompt>" --provider mistral --model mistral-vibe-cli-latest
openclaude -p "<prompt>" --provider gemini  --model gemini-2.0-flash
```

## O fluxo final (com Samuel — Etapa 1)

Você fala: *"Samuel, gera um prompt pra um SaaS de IA em Next.js escalável."*
→ Samuel preenche o `gerador.md`, manda pro `openclaude -p`, e te devolve o prompt (ou já executa a cadeia).

## O que eu NÃO construí no v0 (de propósito)

- **Marketplace / Packs / Analytics** — só fazem sentido com usuários e uso. Loja vazia = desperdício.
- **Visual Builder (Figma) / SDK** — meses de UI. Texto estruturado entrega 90% do valor.
- **Versioning visual** — `git` já versiona e dá diff.
- **Chains/Workflows** — vêm depois: uma chain é só rodar gerador → otimizador → executar em sequência.

Foco: **3 meta-prompts + biblioteca + openclaude.** Quando ISSO te economizar tempo de verdade, subimos a próxima camada.
