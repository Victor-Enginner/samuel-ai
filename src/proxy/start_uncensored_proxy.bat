@echo off
chcp 65001 >nul 2>&1

echo ╔════════════════════════════════════════════════════════════════╗
echo ║        Iniciando Uncensored AI Proxy para Samuel AI            ║
echo ╠════════════════════════════════════════════════════════════════╣
echo.

cd /d "%~dp0"

:: Verificar se Node.js esta instalado
where node >nul 2>&1
if %errorlevel% neq 0 (
    echo ❌ Node.js nao encontrado!
    echo    Por favor instale o Node.js 18+ antes de continuar.
    echo    Download: https://nodejs.org/
    pause
    exit /b 1
)

:: Verificar se as dependencias estao instaladas
if not exist "node_modules" (
    echo 📦 Instalando dependencias do proxy...
    npm install
    if %errorlevel% neq 0 (
        echo ❌ Erro ao instalar dependencias!
        pause
        exit /b 1
    )
    echo ✅ Dependencias instaladas!
)

:: Verificar se o token esta configurado
set TOKEN_FOUND=0
for /f "tokens=2 delims==" %%G in ('findstr "UNCENSORED_PROXY_TOKEN" "..\..\.env" 2^>nul') do (
    if not "%%G"=="" set TOKEN_FOUND=1
)

if %TOKEN_FOUND%==0 (
    echo ⚠️  Aviso: UNCENSORED_PROXY_TOKEN nao encontrado no .env
    echo    Configure o token no arquivo .env:
    echo    UNCENSORED_PROXY_TOKEN=seu_jwt_token_aqui
    echo.
    echo    Ou copie o token fornecido na conversa:
    echo    SEU_TOKEN_AQUI
    echo.
)

:: Iniciar o proxy
echo Iniciando servidor proxy em http://localhost:3000
set PORT=3000
node uncensored_ai_proxy.js

echo.
echo ╠════════════════════════════════════════════════════════════════╣
echo ║  Proxy pronto!                                                  ║
echo ║  Configure no Samuel AI:                                        ║
echo ║  UNCENSORED_PROXY_URL=http://localhost:3000                    ║
echo ║  UNCENSORED_API_TOKEN=seu_token_jwt                            ║
echo ╚════════════════════════════════════════════════════════════════╝
