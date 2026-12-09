@echo off
setlocal EnableExtensions
title FarmerTrust ERP Server (PostgreSQL Local)

pushd "%~dp0\..\.."

if not exist ".env" (
    echo [ERROR] .env file not found.
    echo Run PowerShell script: scripts\windows\setup-postgres.ps1
    popd
    pause
    exit /b 1
)

if not exist "dist\index.html" (
    echo [INFO] Frontend dist bundle missing. Building production assets...
    call npm run build
    if errorlevel 1 (
        echo [ERROR] Build failed.
        popd
        pause
        exit /b 1
    )
)

echo [INFO] Verifying Prisma client...
call npx prisma generate >nul 2>&1

echo [INFO] Starting FarmerTrust ERP on http://localhost:3000 ...
set NODE_ENV=production
call npm start

popd
endlocal
