@echo off
chcp 65001 >nul 2>&1

echo ============================================================================
echo  INSTALADOR DE SERVICOS EXTERNOS PARA SAMUEL AI
echo ============================================================================
echo.
echo Este script instala e configura os servicos externos integrados:
echo   - FreeLLMAPI (agregador de 34+ provedores LLM gratuitos)
echo   - Flowise (construtor visual de workflows de IA)
echo   - Open Notebook (alternativa ao NotebookLM)
echo   - OpenSEO (plataforma SEO open-source)
echo   - Coolify (PaaS auto-hospedado)
echo   - Twenty CRM (CRM open-source)
echo   - CodeRabbit CLI (revisao de codigo com IA)
echo   - No-AI-Slop CLI (deteccao de texto gerado por IA)
echo   - YouTube Automation Agent (automacao de canal YouTube)
echo   - LongCat Video (geracao de videos com IA)
echo   - CodeNotch (monitoramento de limites de IA)
echo   - PrimeIntellect AI Agent (plataforma de agentes de IA)
echo   - DeepSeek Harness (fine-tuning de modelos)
echo   - Firecrawl Anydoc (extracao de dados de documentos)
echo   - Archify (gerenciamento de conhecimento)
echo   - Uncensored AI Proxy (modelos sem censura)
echo.
echo ============================================================================
echo.

setlocal enabledelayedexpansion

:MENU
cls
echo Escolha uma opcao:
echo.
echo 1.  Instalar TODOS os servicos (recomendado)
echo 2.  Instalar FreeLLMAPI (agregador de LLMs)
echo 3.  Instalar Flowise (workflows de IA)
echo 4.  Instalar Open Notebook (notebook open-source)
echo 5.  Instalar OpenSEO (SEO)
echo 6.  Instalar Coolify (deploy)
echo 7.  Instalar Twenty CRM
echo 8.  Instalar CodeRabbit CLI
echo 9.  Instalar No-AI-Slop CLI
echo 10. Instalar YouTube Automation Agent
echo 11. Instalar LongCat Video (geracao de videos)
echo 12. Instalar CodeNotch (monitor de limites de IA)
echo 13. Instalar PrimeIntellect AI Agent
echo 14. Instalar DeepSeek Harness
echo 15. Instalar Firecrawl Anydoc
echo 16. Instalar Archify
echo 17. Instalar Uncensored AI Proxy
echo 18. Configurar variaveis de ambiente
echo.
echo 0.  Sair
echo.

set /p choice=Escolha uma opcao (0-18):

if "%choice%"=="0" goto END
if "%choice%"=="1" goto ALL
if "%choice%"=="2" goto FREELLMAPI
if "%choice%"=="3" goto FLOWISE
if "%choice%"=="4" goto OPEN_NOTEBOOK
if "%choice%"=="5" goto OPENSEO
if "%choice%"=="6" goto COOLIFY
if "%choice%"=="7" goto TWENTY
if "%choice%"=="8" goto CODERABBIT
if "%choice%"=="9" goto NO_AI_SLOP
if "%choice%"=="10" goto YOUTUBE_AGENT
if "%choice%"=="11" goto LONGCAT
if "%choice%"=="12" goto CODENOTCH
if "%choice%"=="13" goto PRIME_AGENT
if "%choice%"=="14" goto DEEPSEEK_HARNESS
if "%choice%"=="15" goto ANYDOC
if "%choice%"=="16" goto ARCHIFY
if "%choice%"=="17" goto UNCENSORED_AI
if "%choice%"=="18" goto CONFIG_ENV

echo Opcao invalida. Tente novamente.
pause
goto MENU

:ALL
call :FREELLMAPI
call :FLOWISE
call :OPEN_NOTEBOOK
call :OPENSEO
call :COOLIFY
call :TWENTY
call :CODERABBIT
call :NO_AI_SLOP
call :YOUTUBE_AGENT
call :LONGCAT
call :CODENOTCH
call :PRIME_AGENT
call :DEEPSEEK_HARNESS
call :ANYDOC
call :ARCHIFY
call :UNCENSORED_AI
call :CONFIG_ENV
goto MENU

:FREELLMAPI
echo.
echo ============================================================================
echo  INSTALANDO FreeLLMAPI
echo ============================================================================
echo.
cd /d "%~dp0"
cd ..
if not exist "external" mkdir external
cd external
if exist "freellmapi" (
    echo FreeLLMAPI ja esta instalado em ./external/freellmapi
) else (
    echo Clonando repositorio FreeLLMAPI...
    git clone https://github.com/tashfeenahmed/freellmapi.git
    if errorlevel 1 (echo ERRO: Nao foi possivel clonar o repositorio FreeLLMAPI & pause & goto MENU)
    cd freellmapi
    echo Criando arquivo .env para FreeLLMAPI...
    (
        echo # FreeLLMAPI Configuration
        echo PORT=8000
        echo REQUIRE_API_KEY=false
        echo LOG_LEVEL=info
    ) > .env
    echo Instalando dependencias...
    npm install
    if errorlevel 1 (echo ERRO: Falha ao instalar dependencias do FreeLLMAPI & pause)
    echo FreeLLMAPI instalado com sucesso!
    echo Para iniciar: cd external/freellmapi && npm start
    echo Acesse: http://localhost:8000
    echo Adicione ao .env do Samuel AI: FREELLMAPI_URL=http://localhost:8000/v1
    cd ..
)
pause
goto MENU

:FLOWISE
echo.
echo ============================================================================
echo  INSTALANDO Flowise
echo ============================================================================
echo.
cd /d "%~dp0"
cd ..
if not exist "external" mkdir external
cd external
if exist "flowise" (
    echo Flowise ja esta instalado em ./external/flowise
) else (
    echo Clonando repositorio Flowise...
    git clone https://github.com/flowiseai/flowise.git
    if errorlevel 1 (echo ERRO: Nao foi possivel clonar o repositorio Flowise & pause & goto MENU)
    cd flowise
    echo Instalando dependencias...
    npm install
    if errorlevel 1 (echo ERRO: Falha ao instalar dependencias do Flowise & pause)
    echo Flowise instalado com sucesso!
    echo Para iniciar: cd external/flowise && npm run start
    echo Acesse: http://localhost:3000
    echo Adicione ao .env do Samuel AI: FLOWISE_URL=http://localhost:3000
    cd ..
)
pause
goto MENU

:OPEN_NOTEBOOK
echo.
echo ============================================================================
echo  INSTALANDO Open Notebook
echo ============================================================================
echo.
cd /d "%~dp0"
cd ..
if not exist "external" mkdir external
cd external
if exist "open-notebook" (
    echo Open Notebook ja esta instalado em ./external/open-notebook
) else (
    echo Clonando repositorio Open Notebook...
    git clone https://github.com/lfnovo/open-notebook.git
    if errorlevel 1 (echo ERRO: Nao foi possivel clonar o repositorio Open Notebook & pause & goto MENU)
    cd open-notebook
    echo Copiando arquivo .env.example...
    copy .env.example .env >nul
    echo Instalando dependencias...
    npm install
    if errorlevel 1 (echo ERRO: Falha ao instalar dependencias do Open Notebook & pause)
    echo Open Notebook instalado com sucesso!
    echo Para iniciar: cd external/open-notebook && npm run start
    echo Acesse: http://localhost:3001
    echo Adicione ao .env do Samuel AI: OPEN_NOTEBOOK_URL=http://localhost:3001
    cd ..
)
pause
goto MENU

:OPENSEO
echo.
echo ============================================================================
echo  INSTALANDO OpenSEO
echo ============================================================================
echo.
cd /d "%~dp0"
cd ..
if not exist "external" mkdir external
cd external
if exist "open-seo" (
    echo OpenSEO ja esta instalado em ./external/open-seo
) else (
    echo Clonando repositorio OpenSEO...
    git clone https://github.com/every-app/open-seo.git
    if errorlevel 1 (echo ERRO: Nao foi possivel clonar o repositorio OpenSEO & pause & goto MENU)
    cd open-seo
    echo Copiando arquivo .env.example...
    if exist .env.example copy .env.example .env >nul
    echo Instalando dependencias...
    npm install
    if errorlevel 1 (echo ERRO: Falha ao instalar dependencias do OpenSEO & pause)
    echo OpenSEO instalado com sucesso!
    echo Para iniciar: cd external/open-seo && npm run start
    echo Acesse: http://localhost:3002
    echo Adicione ao .env do Samuel AI: OPENSEO_URL=http://localhost:3002
    cd ..
)
pause
goto MENU

:COOLIFY
echo.
echo ============================================================================
echo  INSTALANDO Coolify
echo ============================================================================
echo.
cd /d "%~dp0"
cd ..
if not exist "external" mkdir external
cd external
if exist "coolify" (
    echo Coolify ja esta instalado em ./external/coolify
) else (
    echo Clonando repositorio Coolify...
    git clone https://github.com/coollabsio/coolify.git
    if errorlevel 1 (echo ERRO: Nao foi possivel clonar o repositorio Coolify & pause & goto MENU)
    cd coolify
    echo Copiando arquivo .env.example...
    copy .env.example .env >nul
    echo Instalando dependencias...
    npm install
    if errorlevel 1 (echo ERRO: Falha ao instalar dependencias do Coolify & pause)
    echo Coolify instalado com sucesso!
    echo Para iniciar: cd external/coolify && npm run start
    echo Acesse: http://localhost:3000
    echo Adicione ao .env do Samuel AI: COOLIFY_URL=http://localhost:3000
    cd ..
)
pause
goto MENU

:TWENTY
echo.
echo ============================================================================
echo  INSTALANDO Twenty CRM
echo ============================================================================
echo.
cd /d "%~dp0"
cd ..
if not exist "external" mkdir external
cd external
if exist "twenty" (
    echo Twenty CRM ja esta instalado em ./external/twenty
) else (
    echo Clonando repositorio Twenty...
    git clone https://github.com/twentyhq/twenty.git
    if errorlevel 1 (echo ERRO: Nao foi possivel clonar o repositorio Twenty & pause & goto MENU)
    cd twenty
    echo Copiando arquivo .env.example...
    copy .env.example .env >nul
    echo Instalando dependencias...
    npm install
    if errorlevel 1 (echo ERRO: Falha ao instalar dependencias do Twenty & pause)
    echo Twenty CRM instalado com sucesso!
    echo Para iniciar: cd external/twenty && npm run start
    echo Acesse: http://localhost:3000
    echo Adicione ao .env do Samuel AI: TWENTY_URL=http://localhost:3000
    cd ..
)
pause
goto MENU

:CODERABBIT
echo.
echo ============================================================================
echo  INSTALANDO CodeRabbit CLI
echo ============================================================================
echo.
cd /d "%~dp0"
cd ..
echo Instalando CodeRabbit CLI globalmente...
npm install -g @coderabbitai/cli
if errorlevel 1 (echo ERRO: Falha ao instalar CodeRabbit CLI & echo Tente: npm install -g @coderabbitai/cli & pause & goto MENU)
echo CodeRabbit CLI instalado com sucesso!
echo Para autenticar: coderabbit login
echo Adicione ao .env do Samuel AI: CODE_RABBIT_API_KEY=sua_chave_aqui
pause
goto MENU

:NO_AI_SLOP
echo.
echo ============================================================================
echo  INSTALANDO No-AI-Slop CLI
echo ============================================================================
echo.
cd /d "%~dp0"
cd ..
echo Instalando No-AI-Slop CLI globalmente...
npm install -g no-ai-slop
if errorlevel 1 (echo ERRO: Falha ao instalar No-AI-Slop CLI & echo Tente: npm install -g no-ai-slop & pause & goto MENU)
echo No-AI-Slop CLI instalado com sucesso!
echo Para usar: no-ai-slop "seu texto aqui"
pause
goto MENU

:YOUTUBE_AGENT
echo.
echo ============================================================================
echo  INSTALANDO YouTube Automation Agent (AgentTube/Lumen)
echo ============================================================================
echo.
cd /d "%~dp0"
cd ..
if not exist "external" mkdir external
cd external
if exist "youtube-automation-agent" (
    echo YouTube Automation Agent ja esta instalado
) else (
    echo Clonando repositorio YouTube Automation Agent...
    git clone https://github.com/darkzOGx/youtube-automation-agent.git
    if errorlevel 1 (echo ERRO: Nao foi possivel clonar o repositorio & pause & goto MENU)
    cd youtube-automation-agent
    echo Instalando dependencias...
    npm install
    if errorlevel 1 (echo ERRO: Falha ao instalar dependencias & pause & goto MENU)
    echo Criando arquivo .env basico...
    (
        echo # YouTube Automation Agent Configuration
        echo NODE_ENV=production
        echo PORT=3456
        echo CHANNEL_NAME=My YouTube Channel
        echo YOUTUBE_REGION=US
        echo DEFAULT_PRIVACY_STATUS=private
    ) > .env
    echo YouTube Automation Agent instalado com sucesso!
    echo Para iniciar: cd external/youtube-automation-agent && npm start
    echo Acesse: http://localhost:3456
    echo Adicione ao .env do Samuel AI:
    echo YOUTUBE_AGENT_URL=http://localhost:3456
    echo YOUTUBE_AGENT_PATH=external/youtube-automation-agent
    cd ..
)
pause
goto MENU

:LONGCAT
echo.
echo ============================================================================
echo  INSTALANDO LongCat Video
echo ============================================================================
echo.
cd /d "%~dp0"
cd ..
if not exist "external" mkdir external
cd external
if exist "cog-longcat" (
    echo LongCat Video ja esta instalado
) else (
    echo Clonando repositorio cog-longcat...
    git clone https://github.com/lucataco/cog-longcat.git
    if errorlevel 1 (echo ERRO: Nao foi possivel clonar & pause & goto MENU)
    cd cog-longcat
    echo Instalando dependencias...
    pip install -r requirements.txt
    if errorlevel 1 (echo ERRO: Falha ao instalar dependencias & pause)
    echo LongCat Video instalado com sucesso!
    echo Configure COG_API_KEY ou REPLICATE_API_TOKEN no .env do Samuel AI
    echo Para usar: tool longcat_video action: "generate"
    cd ..
)
pause
goto MENU

:CODENOTCH
echo.
echo ============================================================================
echo  INSTALANDO CodeNotch (Windows alternative)
echo ============================================================================
echo.
echo IMPORTANTE: CodeNotch e um app macOS. No Windows, usamos uma alternativa.
echo.
cd /d "%~dp0"
cd ..
if not exist "scripts" mkdir scripts
cd scripts
if exist "codenotch_monitor" (
    echo CodeNotch Windows alternative ja esta configurado
) else (
    echo Criando script de monitoramento...
    mkdir codenotch_monitor
    cd codenotch_monitor
    (
        echo {
        echo   "name": "codenotch-windows-monitor",
        echo   "version": "1.0.0",
        echo   "type": "module",
        echo   "dependencies": {
        echo     "node-fetch": "^3.3.2"
        echo   }
        echo }
    ) > package.json
    echo CodeNotch Windows alternative configurado!
    echo PARA COMPLETAR: cd scripts/codenotch_monitor && npm install
    cd ..
    cd ..
)
pause
goto MENU

:PRIME_AGENT
echo.
echo ============================================================================
echo  INSTALANDO PrimeIntellect AI Agent
echo ============================================================================
echo.
cd /d "%~dp0"
cd ..
if not exist "external" mkdir external
cd external
if exist "prime-agent" (
    echo PrimeIntellect AI Agent ja esta instalado
) else (
    echo Clonando repositorio PrimeIntellect AI Agent...
    git clone https://github.com/PrimeIntellect-ai/prime-agent.git
    if errorlevel 1 (echo ERRO: Nao foi possivel clonar & pause & goto MENU)
    cd prime-agent
    echo Instalando dependencias...
    npm install
    if errorlevel 1 (echo ERRO: Falha ao instalar dependencias & pause)
    echo Criando arquivo .env basico...
    (echo # PrimeIntellect AI Agent & echo PORT=8000 & echo NODE_ENV=development) > .env
    echo PrimeIntellect AI Agent instalado com sucesso!
    echo Para iniciar: cd external/prime-agent && npm run dev
    echo Acesse: http://localhost:8000
    echo Adicione ao .env do Samuel AI: PRIME_AGENT_URL=http://localhost:8000
    cd ..
)
pause
goto MENU

:DEEPSEEK_HARNESS
echo.
echo ============================================================================
echo  INSTALANDO DeepSeek Harness
echo ============================================================================
echo.
cd /d "%~dp0"
cd ..
if not exist "external" mkdir external
cd external
if exist "deepseek-harness" (
    echo DeepSeek Harness ja esta instalado
) else (
    echo Clonando repositorio DeepSeek Harness...
    git clone https://github.com/deepseek-ai/deepseek-harness.git
    if errorlevel 1 (echo ERRO: Nao foi possivel clonar & pause & goto MENU)
    cd deepseek-harness
    echo Instalando dependencias...
    pip install -e .
    if errorlevel 1 (echo ERRO: Falha ao instalar dependencias & echo Tente: cd external/deepseek-harness && pip install -e . & pause)
    echo DeepSeek Harness instalado com sucesso!
    echo Para iniciar: cd external/deepseek-harness && python -m deepseek_harness.server
    echo Acesse: http://localhost:8080
    echo Adicione ao .env do Samuel AI: DEEPSEEK_HARNESS_URL=http://localhost:8080
    cd ..
)
pause
goto MENU

:ANYDOC
echo.
echo ============================================================================
echo  INSTALANDO Firecrawl Anydoc
echo ============================================================================
echo.
cd /d "%~dp0"
cd ..
if not exist "external" mkdir external
cd external
if exist "anydoc" (
    echo Firecrawl Anydoc ja esta instalado
) else (
    echo Clonando repositorio Firecrawl Anydoc...
    git clone https://github.com/firecrawl/anydoc.git
    if errorlevel 1 (echo ERRO: Nao foi possivel clonar & pause & goto MENU)
    cd anydoc
    echo Instalando dependencias...
    npm install
    if errorlevel 1 (echo ERRO: Falha ao instalar dependencias & pause)
    if exist .env.example copy .env.example .env >nul
    echo Firecrawl Anydoc instalado com sucesso!
    echo Para iniciar: cd external/anydoc && npm run start
    echo Acesse: http://localhost:3000
    echo Adicione ao .env do Samuel AI: ANYDOC_URL=http://localhost:3000
    cd ..
)
pause
goto MENU

:ARCHIFY
echo.
echo ============================================================================
echo  INSTALANDO Archify
echo ============================================================================
echo.
cd /d "%~dp0"
cd ..
if not exist "external" mkdir external
cd external
if exist "archify" (
    echo Archify ja esta instalado
) else (
    echo Clonando repositorio Archify...
    git clone https://github.com/tt-a1i/archify.git
    if errorlevel 1 (echo ERRO: Nao foi possivel clonar & pause & goto MENU)
    cd archify
    echo Instalando dependencias...
    npm install
    if errorlevel 1 (echo ERRO: Falha ao instalar dependencias & pause)
    (echo # Archify Configuration & echo PORT=8080 & echo DATABASE_URL=.) > .env
    echo Archify instalado com sucesso!
    echo Para iniciar: cd external/archify && npm run dev
    echo Acesse: http://localhost:8080
    echo Adicione ao .env do Samuel AI: ARCHIFY_URL=http://localhost:8080
    cd ..
)
pause
goto MENU

:UNCENSORED_AI
echo.
echo ============================================================================
echo  INSTALANDO PROXY PARA UNCENSORED AI
echo ============================================================================
echo.
echo Criando proxy em Node.js para Uncensored AI...
cd /d "%~dp0"
cd ..
if not exist "scripts" mkdir scripts
cd scripts
if exist "uncensored_proxy" (
    echo Proxy ja esta configurado
) else (
    mkdir uncensored_proxy
    cd uncensored_proxy
    (
        echo {
        echo   "name": "uncensored-proxy",
        echo   "version": "1.0.0",
        echo   "type": "module",
        echo   "dependencies": {
        echo     "express": "^4.18.2",
        echo     "node-fetch": "^3.3.2",
        echo     "cors": "^2.8.5"
        echo   }
        echo }
    ) > package.json
    (
        echo import express from 'express';
        echo import fetch from 'node-fetch';
        echo import cors from 'cors';
        echo const app = express();
        echo const PORT = process.env.PORT || 3000;
        echo app.use(cors());
        echo app.use(express.json());
        echo app.all('/api/v1/*', async (req, res) => {
        echo   try {
        echo     const response = await fetch('https://uncensored.com/ai/api/v1' + req.path, {
        echo       method: req.method,
        echo       headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + process.env.UNCENSORED_API_TOKEN, ...req.headers },
        echo       body: JSON.stringify(req.body)
        echo     });
        echo     const data = await response.json();
        echo     res.status(response.status).json(data);
        echo   } catch (err) { res.status(500).json({ error: err.message }); }
        echo });
        echo app.get('/health', (req, res) => { res.json({ status: 'ok', version: '1.0' }); });
        echo app.listen(PORT, () => { console.log('Uncensored Proxy rodando em http://localhost:' + PORT); });
    ) > server.js
    echo Proxy para Uncensored AI criado!
    echo PARA COMPLETAR: cd scripts/uncensored_proxy && npm install && node server.js
    echo PROXIMO PASSO: Configure UNCENSORED_API_TOKEN no .env do proxy
    echo Adicione ao .env do Samuel AI: UNCENSORED_PROXY_URL=http://localhost:3000
    echo e UNCENSORED_API_TOKEN=seu_token
    cd ..
    cd ..
)
pause
goto MENU

:CONFIG_ENV
echo.
echo ============================================================================
echo  CONFIGURANDO VARIAVEIS DE AMBIENTE
echo ============================================================================
echo.
cd /d "%~dp0"
cd ..
echo Verificando variaveis do .env...
set updated=0
for %%v in (
    FREELLMAPI_URL FREELLMAPI_API_KEY
    FLOWISE_URL FLOWISE_API_KEY
    OPEN_NOTEBOOK_URL OPEN_NOTEBOOK_API_KEY
    OPENSEO_URL OPENSEO_API_KEY
    COOLIFY_URL COOLIFY_API_KEY
    TWENTY_URL TWENTY_API_KEY
    CODE_RABBIT_API_KEY
    YOUTUBE_AGENT_URL YOUTUBE_AGENT_API_KEY YOUTUBE_AGENT_PORT
    COG_API_KEY REPLICATE_API_TOKEN LONGCAT_MODEL LONGCAT_PROVIDER
    PRIME_AGENT_URL PRIME_AGENT_API_KEY
    DEEPSEEK_HARNESS_URL DEEPSEEK_HARNESS_API_KEY
    ANYDOC_URL ANYDOC_API_KEY
    ARCHIFY_URL ARCHIFY_API_KEY
    UNCENSORED_PROXY_URL UNCENSORED_API_TOKEN
) do (
    findstr /c:"^%%v=" .env >nul
    if errorlevel 1 (echo Adicionando %%v ao .env... & echo %%v=>> .env & set updated=1)
)
if %updated%==1 (echo. & echo Variaveis de ambiente atualizadas!) else (echo. & echo Todas as variaveis ja estao configuradas)
echo.
echo Editando .env...
notepad .env
pause
goto MENU

:END
echo.
echo ============================================================================
echo  INSTALACAO FINALIZADA
echo ============================================================================
echo.
echo Proximos passos:
echo 1. Inicie os servicos que deseja usar
echo 2. Configure as variaveis de ambiente no .env
echo 3. Reinicie o Samuel AI
echo.
pause
exit /b 0
