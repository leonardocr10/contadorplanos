@echo off
chcp 65001 >nul
title Backup do Cotador
cd /d "%~dp0"

rem O banco, os documentos dos clientes e as imagens vão num arquivo só, igual ao do botão Fazer backup.
if exist "%ProgramFiles%\nodejs\node.exe" set "PATH=%ProgramFiles%\nodejs;%PATH%"
node --disable-warning=ExperimentalWarning scripts\fazer-backup.js
pause
