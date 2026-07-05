# Biblioteca de Prompts de Código — Samuel AI

Prompts **afiados**, um por tipo de tarefa, pra mandar pro seu agente de código (o CLI headless).
São o "vocabulário" que o Samuel vai usar pra comandar o agente — mas funcionam sozinhos hoje.

## Como usar (3 modos)

1. **Manual:** copie o conteúdo do prompt, troque `$ARGUMENTS` pela sua tarefa e cole no seu CLI de código.
2. **Slash command:** se o seu CLI suporta comandos customizados, aponte-o pra esta pasta. O nome do arquivo vira o comando (`criar-rota.md` → `/criar-rota`).
3. **Via Samuel (Etapa 1, futuro):** a ferramenta `codar` vai ler o arquivo certo, preencher `$ARGUMENTS` com o que você falou e passar pro CLI na pasta do projeto.

## Comandos disponíveis

| Comando            | Pra quê                                                        |
|--------------------|---------------------------------------------------------------|
| `/criar-rota`      | Criar um endpoint/rota seguindo os padrões do projeto         |
| `/escrever-teste`  | Escrever testes pra um arquivo ou função                       |
| `/refatorar`       | Limpar código sem mudar o comportamento                        |
| `/corrigir-bug`    | Achar a causa raiz e corrigir com a menor mudança possível     |
| `/revisar-codigo`  | Revisar um diff/arquivo (só aponta, não edita)                 |

## A anatomia (por que todos são iguais por dentro)

Todo prompt tem 5 seções, sempre na mesma ordem. Isso é de propósito — é o que faz o agente parar de "alucinar" e começar a trabalhar:

1. **Antes de escrever** → obriga a LER o código relevante primeiro. Sem isso, o agente inventa padrões.
2. **Regras** → trava o escopo. "Só mexa no necessário, siga o estilo do redor."
3. **Faça / Entregue** → os passos concretos da tarefa.
4. **Pronto quando** → a definição de pronto + **verificação** (rodar testes/lint). Sem isso, "terminei" não quer dizer nada.
5. **Responda com** → relatório estruturado: o que mudou, como verificou, o que ficou de fora.

## Criar um comando novo

Copie qualquer arquivo, mantenha as 5 seções e o frontmatter (`description`, `argument-hint`).
Regra de ouro: **todo prompt força ler-antes-de-escrever, escopo mínimo, verificação e relatório.** Se o seu novo prompt não tem isso, ele vai dar trabalho depois.
