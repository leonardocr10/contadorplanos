@echo off
chcp 65001 >nul
title Cotador: ligar junto com o Windows
cd /d "%~dp0"

rem Para desfazer: iniciar-com-windows.bat remover
set OPCAO=
if /i "%~1"=="remover" set OPCAO=-Remover
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\iniciar-com-windows.ps1 %OPCAO%
echo.
pause
