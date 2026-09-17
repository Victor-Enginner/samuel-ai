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
echo   - CodeRabbit CLI (revisão de código com IA)
echo   - No-AI-Slop CLI (limpeza de texto)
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
echo 10. Configurar variáveis de ambiente
 echo.
echo 0.  Sair
echo.

set /p choice=Escolha uma opção (0-10):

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
if "%choice%"=="10" goto CONFIG_ENV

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
