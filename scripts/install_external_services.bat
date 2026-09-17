@echo off
chcp 65001 >nul 2>&1

echo ============================================================================
echo  INSTALADOR DE SERVIÇOS EXTERNOS PARA SAMUEL AI
echo ============================================================================
echo.
echo Este script instala e configura os serviços externos integrados:
echo   - FreeLLMAPI (agregador de 34+ provedores LLM gratuitos)
echo   - Flowise (construtor visual de workflows de IA)
echo   - Open Notebook (alternativa ao NotebookLM)
echo   - OpenSEO (plataforma SEO open-source)
echo   - Coolify (PaaS auto-hospedado)
echo   - Twenty CRM (CRM open-source)
echo   - CodeRabbit CLI (revisao de codigo com IA)
echo   - No-AI-Slop CLI (limpeza de texto)
echo   - YouTube Automation Agent (automacao de canal YouTube)
echo   - LongCat Video (geracao de videos com IA)
echo   - CodeNotch (monitoramento de limites de IA)
echo.
echo ============================================================================
echo.

setlocal enabledelayedexpansion

:MENU
cls
echo Escolha uma opção:
echo.
echo 1.  Instalar TODOS os serviços (recomendado)
echo 2.  Instalar FreeLLMAPI (agregador de LLMs)
echo 3.  Instalar Flowise (workflows de IA)
echo 4.  Instalar Open Notebook (pesquisa com IA)
echo 5.  Instalar OpenSEO (SEO)
echo 6.  Instalar Coolify (deploy)
echo 7.  Instalar Twenty CRM
echo 8.  Instalar CodeRabbit CLI
 echo 9.  Instalar No-AI-Slop CLI
echo 10. Instalar YouTube Automation Agent
echo 11. Instalar LongCat Video (geracao de videos)
echo 12. Instalar CodeNotch (monitor de limites de IA - Windows)
echo 13. Configurar variaveis de ambiente
 echo.
echo 0.  Sair
echo.

set /p choice=Escolha uma opção (0-13):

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
if "%choice%"=="13" goto CONFIG_ENV

echo Opção inválida. Tente novamente.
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
    echo FreeLLMAPI já está instalado em ./external/freellmapi
) else (
    echo Clonando repositório FreeLLMAPI...
    git clone https://github.com/tashfeenahmed/freellmapi.git
    if errorlevel 1 (
        echo ERRO: Não foi possível clonar o repositório FreeLLMAPI
        pause
        goto MENU
    )
    
    cd freellmapi
    echo Criando arquivo .env para FreeLLMAPI...
    (
        echo # FreeLLMAPI Configuration
        echo # Portas: 8000 para a API
        echo PORT=8000
        echo # Habilitar API key opcional
        echo REQUIRE_API_KEY=false
        echo # Log level
        echo LOG_LEVEL=info
    ) > .env
    
    echo Instalando dependências...
    npm install
    if errorlevel 1 (
        echo ERRO: Falha ao instalar dependências do FreeLLMAPI
        pause
    )
    
    echo FreeLLMAPI instalado com sucesso!
    echo Para iniciar: cd external/freellmapi && npm start
    echo Acesse: http://localhost:8000
    echo.
    echo Adicione ao .env do Samuel AI:
    echo FREELLMAPI_URL=http://localhost:8000/v1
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
    echo Flowise já está instalado em ./external/flowise
) else (
    echo Clonando repositório Flowise...
    git clone https://github.com/flowiseai/flowise.git
    if errorlevel 1 (
        echo ERRO: Não foi possível clonar o repositório Flowise
        pause
        goto MENU
    )
    
    cd flowise
    echo Instalando dependências...
    npm install
    if errorlevel 1 (
        echo ERRO: Falha ao instalar dependências do Flowise
        pause
    )
    
    echo Flowise instalado com sucesso!
    echo Para iniciar: cd external/flowise && npm run start
    echo Acesse: http://localhost:3000
    echo.
    echo Adicione ao .env do Samuel AI:
    echo FLOWISE_URL=http://localhost:3000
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
    echo Open Notebook já está instalado em ./external/open-notebook
) else (
    echo Clonando repositório Open Notebook...
    git clone https://github.com/lfnovo/open-notebook.git
    if errorlevel 1 (
        echo ERRO: Não foi possível clonar o repositório Open Notebook
        pause
        goto MENU
    )
    
    cd open-notebook
    echo Copiando arquivo .env.example...
    copy .env.example .env >nul
    
    echo Instalando dependências...
    npm install
    if errorlevel 1 (
        echo ERRO: Falha ao instalar dependências do Open Notebook
        pause
    )
    
    echo Open Notebook instalado com sucesso!
    echo Para iniciar: cd external/open-notebook && npm run start
    echo Acesse: http://localhost:3001
    echo.
    echo Adicione ao .env do Samuel AI:
    echo OPEN_NOTEBOOK_URL=http://localhost:3001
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
    echo OpenSEO já está instalado em ./external/open-seo
) else (
    echo Clonando repositório OpenSEO...
    git clone https://github.com/every-app/open-seo.git
    if errorlevel 1 (
        echo ERRO: Não foi possível clonar o repositório OpenSEO
        pause
        goto MENU
    )
    
    cd open-seo
    echo Copiando arquivo .env.example...
    if exist .env.example copy .env.example .env >nul
    
    echo Instalando dependências...
    npm install
    if errorlevel 1 (
        echo ERRO: Falha ao instalar dependências do OpenSEO
        pause
    )
    
    echo OpenSEO instalado com sucesso!
    echo Para iniciar: cd external/open-seo && npm run start
    echo Acesse: http://localhost:3002
    echo.
    echo Adicione ao .env do Samuel AI:
    echo OPENSEO_URL=http://localhost:3002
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
    echo Coolify já está instalado em ./external/coolify
) else (
    echo Clonando repositório Coolify...
    git clone https://github.com/coollabsio/coolify.git
    if errorlevel 1 (
        echo ERRO: Não foi possível clonar o repositório Coolify
        pause
        goto MENU
    )
    
    cd coolify
    echo Copiando arquivo .env.example...
    copy .env.example .env >nul
    
    echo Instalando dependências...
    npm install
    if errorlevel 1 (
        echo ERRO: Falha ao instalar dependências do Coolify
        pause
    )
    
    echo Coolify instalado com sucesso!
    echo Para iniciar: cd external/coolify && npm run start
    echo Acesse: http://localhost:3000
    echo.
    echo Adicione ao .env do Samuel AI:
    echo COOLIFY_URL=http://localhost:3000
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
    echo Twenty CRM já está instalado em ./external/twenty
) else (
    echo Clonando repositório Twenty...
    git clone https://github.com/twentyhq/twenty.git
    if errorlevel 1 (
        echo ERRO: Não foi possível clonar o repositório Twenty
        pause
        goto MENU
    )
    
    cd twenty
    echo Copiando arquivo .env.example...
    copy .env.example .env >nul
    
    echo Instalando dependências...
    npm install
    if errorlevel 1 (
        echo ERRO: Falha ao instalar dependências do Twenty
        pause
    )
    
    echo Twenty CRM instalado com sucesso!
    echo Para iniciar: cd external/twenty && npm run start
    echo Acesse: http://localhost:3000
    echo.
    echo Adicione ao .env do Samuel AI:
    echo TWENTY_URL=http://localhost:3000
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
if errorlevel 1 (
    echo ERRO: Falha ao instalar CodeRabbit CLI
    echo Tente: npm install -g @coderabbitai/cli
    pause
    goto MENU
)

echo CodeRabbit CLI instalado com sucesso!
echo Para autenticar: coderabbit login
echo.
echo Adicione ao .env do Samuel AI:
echo CODE_RABBIT_API_KEY=sua_chave_aqui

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
if errorlevel 1 (
    echo ERRO: Falha ao instalar No-AI-Slop CLI
    echo Tente: npm install -g no-ai-slop
    pause
    goto MENU
)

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
    echo YouTube Automation Agent já está instalado em ./external/youtube-automation-agent
) else (
    echo Clonando repositório YouTube Automation Agent...
    git clone https://github.com/darkzOGx/youtube-automation-agent.git
    if errorlevel 1 (
        echo ERRO: Não foi possível clonar o repositório YouTube Automation Agent
        pause
        goto MENU
    )
    
    cd youtube-automation-agent
    echo Instalando dependências...
    npm install
    if errorlevel 1 (
        echo ERRO: Falha ao instalar dependências
        echo Tente manualmente: cd external/youtube-automation-agent && npm install
        pause
        goto MENU
    )
    
    echo Criando arquivo .env básico...
    (
        echo # YouTube Automation Agent Configuration
        echo # Gerado por Samuel AI
        echo.
        echo # Application
        echo NODE_ENV=production
        echo PORT=3456
        echo CHANNEL_NAME=My YouTube Channel
        echo TARGET_AUDIENCE=
        echo YOUTUBE_REGION=US
        echo DEFAULT_PRIVACY_STATUS=private
        echo.
        echo # AI Provider (escolha um)
        echo # OPENAI_API_KEY=
        echo # OPENROUTER_API_KEY=
        echo # GEMINI_API_KEY=
        echo.
        echo # YouTube Data API
        echo # Coloque as credenciais em config/credentials.json
        echo.
        echo # Performance
        echo MAX_CONCURRENT_JOBS=1
        echo GENERATION_STAGE_MAX_ATTEMPTS=2
        echo GENERATION_RETRY_BASE_MS=1000
    ) > .env
    
    echo YouTube Automation Agent instalado com sucesso!
    echo.
    echo PRÓXIMOS PASSOS:
    echo 1. Configure as credenciais do YouTube Data API
    echo    - Crie um projeto no Google Cloud Console
    echo    - Ative a API "YouTube Data API v3"
    echo    - Crie credenciais OAuth 2.0 (Desktop app)
    echo    - Salve como config/credentials.json
    echo.
    echo 2. Configure um provedor de IA no .env
    echo    - Escolha um: OPENAI_API_KEY, OPENROUTER_API_KEY ou GEMINI_API_KEY
    echo.
    echo 3. Inicie o serviço:
    echo    cd external/youtube-automation-agent && npm start
    echo.
    echo 4. Acesse o dashboard: http://localhost:3456
    echo.
    echo 5. Execute o walkthrough: npm run walkthrough
    echo.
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
echo  INSTALANDO LongCat Video (geracao de videos com IA)
echo ============================================================================
echo.

cd /d "%~dp0"
cd ..

if not exist "external" mkdir external
cd external

if exist "cog-longcat" (
    echo LongCat Video (cog-longcat) ja esta instalado em ./external/cog-longcat
) else (
    echo Clonando repositorio cog-longcat...
    git clone https://github.com/lucataco/cog-longcat.git
    if errorlevel 1 (
        echo ERRO: Nao foi possivel clonar o repositorio cog-longcat
        pause
        goto MENU
    )
    
    cd cog-longcat
    echo Instalando dependencias...
    pip install -r requirements.txt
    if errorlevel 1 (
        echo ERRO: Falha ao instalar dependencias do cog-longcat
        echo Tente manualmente: cd external/cog-longcat && pip install -r requirements.txt
        pause
        cd ..
        goto MENU
    )
    
    echo LongCat Video instalado com sucesso!
    echo.
    echo PROXIMOS PASSOS:
    echo 1. Configure COG_API_KEY ou REPLICATE_API_TOKEN no .env do Samuel AI
    echo 2. Use a tool longcat_video com action: "generate"
    echo.
    echo Para usar com Cog:
    echo    - Crie conta em https://cog.ai
    echo    - Obtenha sua API key
    echo    - Adicione ao .env: COG_API_KEY=sua_chave
    echo.
    echo Para usar com Replicate:
    echo    - Crie conta em https://replicate.com
    echo    - Obtenha sua API token
    echo    - Adicione ao .env: REPLICATE_API_TOKEN=sua_chave
    cd ..
)

pause
goto MENU

:CODENOTCH
echo.
echo ============================================================================
echo  INSTALANDO CodeNotch (monitor de limites de IA)
echo ============================================================================
echo.

echo IMPORTANTE: CodeNotch e um app macOS e NAO funciona no Windows.
echo.
echo Para Windows, vou configurar uma alternativa em Node.js...

cd /d "%~dp0"
cd ..

if not exist "scripts" mkdir scripts
cd scripts

if exist "codenotch_monitor" (
    echo CodeNotch Windows alternative ja esta configurado em ./scripts/codenotch_monitor
) else (
    echo Criando script de monitoramento para Windows...
    mkdir codenotch_monitor
    cd codenotch_monitor
    
    echo Criando package.json...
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
    
    echo.
    echo CodeNotch Windows alternative configurado!
    echo.
    echo PARA COMPLETAR A INSTALACAO:
    echo 1. cd scripts/codenotch_monitor
    echo 2. npm install
    echo 3. Use a tool codenotch com action: "setup_windows" para configurar automaticamente
    echo.
    echo Para monitorar limites manualmente:
    echo - Use a tool codenotch com action: "check_limits"
    cd ..
    cd ..
)

pause
goto MENU

:CONFIG_ENV
echo.
echo ============================================================================
echo  CONFIGURANDO VARIÁVEIS DE AMBIENTE
 echo ============================================================================
echo.

cd /d "%~dp0"
cd ..

echo Verificando se as variáveis já estão no .env...

set updated=0

for %%v in (
    FREELLMAPI_URL FREELLMAPI_API_KEY
    FLOWISE_URL FLOWISE_API_KEY
    OPEN_NOTEBOOK_URL OPEN_NOTEBOOK_API_KEY
    OPENSEO_URL OPENSEO_API_KEY
    COOLIFY_URL COOLIFY_API_KEY
    TWENTY_URL TWENTY_API_KEY
    CODE_RABBIT_API_KEY
    NO_AI_SLOP_API_URL
    YOUTUBE_AGENT_URL YOUTUBE_AGENT_API_KEY YOUTUBE_AGENT_PORT YOUTUBE_AGENT_PATH
    COG_API_KEY REPLICATE_API_TOKEN LONGCAT_MODEL LONGCAT_PROVIDER
    CODENOTCH_ENABLED CURSOR_API_KEY
) do (
    echo Verificando %%v...
    findstr /c:"^%%v=" .env >nul
    if errorlevel 1 (
        echo Adicionando %%v ao .env...
        echo %%v=>> .env
        set updated=1
    )
)

if %updated%==1 (
    echo.
    echo Variáveis de ambiente atualizadas!
) else (
    echo.
    echo Todas as variáveis já estão configuradas no .env
)

echo.
echo Editando .env para configurar os serviços...
notepad .env

pause
goto MENU

:END
echo.
echo ============================================================================
echo  INSTALAÇÃO FINALIZADA
 echo ============================================================================
echo.
echo Próximos passos:
echo 1. Inicie os serviços que deseja usar
echo 2. Configure as variáveis de ambiente no .env
3. Reinicie o Samuel AI
echo.
pause
exit /b 0
