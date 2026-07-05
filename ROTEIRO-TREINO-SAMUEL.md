# Roteiro de Treino — Samuel AI

Objetivo: exercitar o Samuel e **validar a memória** (fatos + a camada episódica nova) conversando de verdade.
Fale por voz ou digite — tanto faz. **Frases de evento precisam ter mais de ~25 caracteres** pra virarem episódio.

## Como subir
1. Terminal na pasta `samuel-ai` → `npm start` (ou double-click em `start.bat`)
2. Abra **http://localhost:5070**
3. Espere o log `[embeddings] modelo pronto ✓` e o servidor no ar.

---

## Bloco 0 — Está vivo?
- "quem é você" → pipeline + LLM respondendo
- "que horas são" → tool simples funcionando

## Bloco 1 — Ensinar FATOS (memória semântica)
Diga, um por vez:
- "meu nome é Victor"
- "eu construo IA e tenho vários projetos: ELITE-ROLETA, ODYSSEUS e LIA"
- "prefiro respostas curtas e diretas"
- "meu PC é um i7-3770S, 16GB de RAM, sem placa de vídeo"

Confira na mesma sessão:
- "qual é o meu nome?" → tem que responder **Victor**
- "como eu prefiro as respostas?" → curtas/diretas

➜ Valida: extração de fatos (reflect) + injeção no contexto.

## Bloco 2 — Criar EPISÓDIOS (o que aconteceu / combinados)
Frases de **evento/decisão**, completas (> 25 caracteres):
- "combinamos que o próximo passo do Samuel é validar a memória episódica e depois fazer o FTS5"
- "decidi usar o Mistral grátis pra código, não o llama local"
- "ficou definido que eu vou treinar o Samuel toda manhã"

(Viram episódios em background — sem confirmação na tela. A prova vem no Bloco 3.)

## Bloco 3 — Testar o RECALL episódico (a prova do que construímos)
Gatilhos de passado, pra ele chamar a tool `memoria_buscar`:
- "o que a gente combinou sobre o próximo passo do Samuel?"
- "lembra qual modelo eu decidi usar pra código?"
- "o que ficou definido sobre treinar o Samuel?"

➜ Tem que trazer de volta o que você disse no Bloco 2.
⚠ Se NÃO lembrar: pode ser o modelo não ter chamado a ferramenta (roteamento), não memória quebrada. Confirme com o raio-x abaixo.

## Bloco 4 — A PROVA DE FOGO: memória entre sessões
1. **Pare** o Samuel (Ctrl+C no terminal) — ou comece uma conversa nova.
2. **Suba de novo.**
3. Pergunte: "qual é o meu nome?" e "o que a gente combinou sobre o Samuel?"

➜ Se lembrar **depois de reiniciar** = memória persistente provada. É exatamente pra isso que a camada existe.

## Bloco 5 — Treino geral (opcional)
- "abre a calculadora" / "abre o vscode"
- "pesquisa Node.js no google"
- "quais skills você tem?"

---

## Raio-X da memória (opcional, sob o capô)
Com o Samuel **parado**, rode na pasta `samuel-ai`:
```
node scripts/inspecionar-memoria.mjs
```
Mostra quantos fatos e episódios o Samuel gravou + os últimos. **Só leitura — não altera nada.**
```
