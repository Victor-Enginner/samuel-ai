@echo off
chcp 65001 >nul

:: Adiciona Node.js ao PATH (caso não esteja)
set PATH=C:\Program Files\nodejs;%PATH%

:: Verifica se .env existe
if not exist .env (
    echo ❌ Arquivo .env não encontrado.
    echo    Execute install.bat primeiro!
    pause
    exit /b 1
)

:: Verifica se node_modules existe
if not exist node_modules (
    echo 📦 Instalando dependências...
    npm install
)

:: Cria pasta data se não existir
if not exist data mkdir data

echo.
echo 🚀 Iniciando Samuel AI...
echo    Abra a URL protegida que aparecera abaixo.
echo    Pressione Ctrl+C para parar.
echo.

node src/server.js
