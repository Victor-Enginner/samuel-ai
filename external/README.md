# external/ — programas de terceiros controlados pelo Samuel

Esta pasta NÃO é versionada (só este arquivo): são clones de terceiros, grandes e com histórico próprio.
O registro do que o Samuel controla está em `data/apps_externas.json`; o ciclo de vida (status/iniciar/parar/instalar) em `src/system/externalApps.js`.

Para recriar em outra máquina (clones rasos):

```bash
cd external
git clone --depth 1 https://github.com/anil-matcha/open-generative-ai open-generative-ai
git clone --depth 1 https://github.com/Autom8AI/Open-Higgsfield-AI open-higgsfield-ai
git clone --depth 1 https://github.com/lfnovo/open-notebook open-notebook
git clone --depth 1 https://github.com/MiniMax-AI/cli minimax-cli
git clone --depth 1 https://github.com/tashfeenahmed/freellmapi freellmapi
git clone --depth 1 https://github.com/lllyasviel/Fooocus fooocus
git clone --depth 1 https://github.com/OpenHands/OpenHands openhands
git clone --depth 1 https://github.com/public-apis/public-apis public-apis
git clone --depth 1 https://github.com/bradAGI/awesome-cli-coding-agents awesome-cli-coding-agents
git clone --depth 1 https://github.com/EvanThomasLuke/Awesome-AI-Hacking-Agents awesome-ai-hacking-agents
git clone --depth 1 https://github.com/halofyai/halofy halofy
```

Depois use o próprio Samuel ("instala o open generative ai") ou `apps_externas action=instalar id=...` — a instalação exige aprovação e roda `npm install --ignore-scripts`.

Notas: Open Generative AI / Higgsfield usam a MuAPI (créditos); Open Notebook exige Docker; MiniMax CLI exige plano pago.
O MoneyPrinter é um projeto separado do usuário (`MONEYPRINTER_PATH` ou o caminho em `data/apps_externas.json`).
