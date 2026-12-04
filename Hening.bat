@echo off
rem Klik dua kali file ini untuk membuka jendela Hening.
cd /d "%~dp0"
python -m hening gui
if errorlevel 1 (
  echo.
  echo Gagal membuka Hening. Pastikan Python 3.10+ terpasang dan ketik  python --version  untuk cek.
  pause
)
