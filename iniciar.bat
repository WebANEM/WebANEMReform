@echo off
chcp 65001 >nul
cd /d "%~dp0"
set PYTHONIOENCODING=utf-8
start "" http://localhost:8000/
python servidor.py 8000
pause
