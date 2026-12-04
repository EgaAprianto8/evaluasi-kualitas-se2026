@echo off
title SE2026 Kualitas Data - 3206 Kab. Tasikmalaya
cd /d "%~dp0"
set NEXT_TELEMETRY_DISABLED=1

if not exist ".next\BUILD_ID" (
  echo Membangun aplikasi Next.js...
  call npm.cmd run build
)

echo Menjalankan Next.js Dashboard (http://127.0.0.1:8326)...
start "" http://127.0.0.1:8326
npm.cmd run start
