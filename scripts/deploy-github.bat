@echo off
setlocal enabledelayedexpansion

echo ============================================================
echo   Deploy para GitHub Pages - Secretaria Virtual IAD v2.0
echo ============================================================
echo.

cd /d "%~dp0.."

git status >nul 2>&1
if errorlevel 1 (
    echo [ERRO] Este diretorio nao e um repositorio Git valido.
    echo.
    pause
    exit /b 1
)

for /f "delims=" %%n in ('git config user.name') do set GIT_USER=%%n
if "%GIT_USER%"=="" (
    echo [CONFIG] Seu nome no Git ainda nao esta configurado neste PC.
    set /p GIT_USER="Digite seu nome (ex: Felipe Braga): "
    if "!GIT_USER!"=="" (
        echo Operacao cancelada.
        pause
        exit /b 1
    )
    git config --global user.name "!GIT_USER!"
)

for /f "delims=" %%e in ('git config user.email') do set GIT_EMAIL=%%e
if "%GIT_EMAIL%"=="" (
    echo [CONFIG] Seu e-mail no Git ainda nao esta configurado neste PC.
    set /p GIT_EMAIL="Digite seu e-mail da conta GitHub (ex: felipe.braga@ufjf.br): "
    if "!GIT_EMAIL!"=="" (
        echo Operacao cancelada.
        pause
        exit /b 1
    )
    git config --global user.email "!GIT_EMAIL!"
)

for /f "delims=" %%r in ('git remote') do set HAS_REMOTE=%%r
if "%HAS_REMOTE%"=="" (
    echo.
    echo [CONFIG] Nenhum repositorio remoto do GitHub conectado ainda.
    echo Crie um repositorio vazio no site github.com e cole a URL abaixo.
    set /p REPO_URL="URL do repositorio GitHub (ex: https://github.com/seu-usuario/secretaria-virtual-v2.git): "
    if "!REPO_URL!"=="" (
        echo Operacao cancelada.
        pause
        exit /b 1
    )
    git remote add origin "!REPO_URL!"
)

set MSG=%~1
if "%MSG%"=="" set MSG=Atualizacao Secretaria Virtual IAD v2.0

git add -A
git commit -m "%MSG%"
if errorlevel 1 (
    echo [INFO] Nenhuma alteracao nova para commit ou commit ja realizado.
)

git branch -M main
git push -u origin main
if errorlevel 1 (
    echo.
    echo [ERRO] Nao foi possivel enviar para o GitHub. Verifique sua conexao ou autenticacao.
    pause
    exit /b 1
)

echo.
echo [OK] Codigo enviado para a branch main com sucesso!
echo Proximo passo no site do GitHub:
echo   Acesse Settings ^> Pages ^> Source: Deploy from a branch ^(main / root^) e clique Save.
echo.
pause
endlocal
