@echo off
rem Duplo clique: liga o servidor local (se ainda nao estiver ligado) e abre o dashboard.
rem Sem Python, abre o painel direto do arquivo: o site nao depende de servidor.
rem Outra porta: "Abrir Fluxo.bat" 8080
setlocal
cd /d "%~dp0"
set "PORTA=%~1"
if "%PORTA%"=="" set "PORTA=8000"
set "URL=http://localhost:%PORTA%/nexora/painel.html"

call :no_ar && goto abrir

rem "where python" nao basta: o Windows traz um python.exe falso que so abre a loja
python -c "" >nul 2>&1 || goto sem_servidor
start "Fluxo - feche esta janela para desligar" /min python -m http.server %PORTA% --bind 127.0.0.1

for /l %%i in (1,1,10) do (
  call :no_ar && goto abrir
  ping -n 2 127.0.0.1 >nul
)

:sem_servidor
start "" "%~dp0nexora\painel.html"
exit /b

:abrir
start "" "%URL%"
exit /b

:no_ar
curl -s -f -m 2 "%URL%" 2>nul | findstr /c:"Fluxo" >nul
exit /b
