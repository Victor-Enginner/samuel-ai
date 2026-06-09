@echo off
chcp 65001 >nul
echo.
echo ╔══════════════════════════════════════════════════════╗
echo ║     Instalando Node.js 22 LTS para Samuel AI        ║
echo ╚══════════════════════════════════════════════════════╝
echo.
echo Baixando instalador do Node.js...

:: Baixa o instalador do Node.js 22 LTS
powershell -Command "Invoke-WebRequest -Uri 'https://nodejs.org/dist/v22.16.0/node-v22.16.0-x64.msi' -OutFile '%TEMP%\node-installer.msi' -UseBasicParsing"

if errorlevel 1 (
    echo.
    echo ❌ Erro ao baixar. Verifique sua internet.
    echo.
    echo Ou instale manualmente em: https://nodejs.org
    pause
    exit /b 1
)

echo.
echo Instalando Node.js (aguarde)...
msiexec /i "%TEMP%\node-installer.msi" /qn /norestart

echo.
echo ✅ Node.js instalado!
echo.
echo Agora feche e abra um novo terminal, depois rode:
echo    install.bat
echo.
pause
