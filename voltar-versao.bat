@echo off
chcp 65001 >nul
title Voltar versão do Cotador
cd /d "%~dp0"

rem Para quando uma atualização deu problema e o cotador não abre. Feche a janela dele antes.
if exist "%ProgramFiles%\nodejs\node.exe" set "PATH=%ProgramFiles%\nodejs;%PATH%"
node --disable-warning=ExperimentalWarning scripts\voltar-versao.js
pause
