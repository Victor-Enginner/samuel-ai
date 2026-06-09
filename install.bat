@echo off
chcp 65001 >nul
echo.
echo ╔══════════════════════════════════════════════════╗
echo ║         Samuel AI — Instalação                   ║
echo ╚══════════════════════════════════════════════════╝
echo.

:: Adiciona Node.js ao PATH
set PATH=C:\Program Files\nodejs;%PATH%

:: Verifica Node.js
node --version >nul 2>&1
if errorlevel 1 (
    echo ❌ Node.js não encontrado!
    echo.
    echo Por favor instale o Node.js 20+ antes de continuar:
    echo    https://nodejs.org  ^(clique no botão verde LTS^)
    echo.
    echo Depois de instalar, feche e abra esta janela novamente.
    pause
    exit /b 1
)

echo ✅ Node.js encontrado:
node --version

:: Verifica se já tem .env
if exist .env (
    echo ✅ Arquivo .env já existe.
) else (
    echo.
    echo 📋 Configurando seu arquivo .env...
    echo.
    
    :: Copia o exemplo
    copy .env.example .env >nul
    
    echo ┌──────────────────────────────────────────────────┐
    echo │  Você precisa de uma chave de API gratuita       │
    echo │                                                  │
    echo │  RECOMENDADO — Groq ^(100%% gratuito^):             │
    echo │  1. Acesse: https://console.groq.com             │
    echo │  2. Login com Google                             │
    echo │  3. Crie uma API Key                             │
    echo │  4. Cole a chave abaixo                          │
    echo │                                                  │
    echo │  Ou pressione ENTER para pular ^(configura depois^) │
    echo └──────────────────────────────────────────────────┘
    echo.
    
    set /p GROQ_KEY="Cole sua chave Groq aqui (ou ENTER para pular): "
    
    if not "%GROQ_KEY%"=="" (
        :: Substitui a chave no .env
        powershell -Command "(Get-Content .env) -replace 'gsk_SUA_CHAVE_GROQ_AQUI', '%GROQ_KEY%' | Set-Content .env"
        echo ✅ Chave Groq configurada!
    ) else (
        echo ⚠️  Chave não configurada. Edite o arquivo .env antes de iniciar.
    )
)

:: Instala dependências
echo.
echo 📦 Instalando dependências...
npm install

if errorlevel 1 (
    echo ❌ Erro ao instalar dependências.
    pause
    exit /b 1
)

:: Cria pasta data
if not exist data mkdir data

echo.
echo ╔══════════════════════════════════════════════════╗
echo ║  ✅ Instalação concluída!                        ║
echo ║                                                  ║
echo ║  Para iniciar o Samuel AI:                       ║
echo ║     Double-click em  start.bat                   ║
echo ║  Ou rode:  npm start                             ║
echo ║                                                  ║
echo ║  Depois acesse: http://localhost:5070            ║
echo ╚══════════════════════════════════════════════════╝
echo.
pause
