<#
.SYNOPSIS
    FarmerTrust ERP - Windows Native PostgreSQL Setup Script (No Docker Required)
.DESCRIPTION
    Initializes a local PostgreSQL 15/16+ database and user, generates strong secrets in .env,
    installs Node dependencies, pushes/deploys Prisma migrations, generates the Prisma client,
    and builds the production bundle for Windows local execution.
#>
param(
    [string]$PgHost = "localhost",
    [int]$PgPort = 5432,
    [string]$PgAdminUser = "postgres",
    [string]$AppDbUser = "farmer_trust",
    [string]$AppDbName = "farmer_trust_erp"
)

$ErrorActionPreference = "Stop"
Write-Host "=== FarmerTrust ERP - Windows PostgreSQL Local Setup ===" -ForegroundColor Cyan

$ProjectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
Set-Location $ProjectRoot

# 1. Verify Node.js & psql availability
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    throw "Node.js is not installed or not in PATH. Install Node.js 20 LTS first."
}
if (-not (Get-Command psql -ErrorAction SilentlyContinue)) {
    Write-Warning "psql.exe not found in PATH. Add PostgreSQL bin folder (e.g. C:\Program Files\PostgreSQL\16\bin) to PATH."
    throw "Missing psql CLI."
}

# 2. Generate secure credentials if .env does not exist
function New-HexSecret([int]$Bytes = 32) {
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    $buf = New-Object byte[] $Bytes
    $rng.GetBytes($buf)
    return ([BitConverter]::ToString($buf) -replace '-', '').ToLower()
}

$EnvFile = Join-Path $ProjectRoot ".env"
$DbPass = New-HexSecret 16
$AuthSecret = New-HexSecret 32
$BackupKey = New-HexSecret 32

if (-not (Test-Path $EnvFile)) {
    Write-Host "Creating PostgreSQL role '$AppDbUser' and database '$AppDbName'..." -ForegroundColor Yellow
    $sql = @"
DO \$\$
BEGIN
   IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = '$AppDbUser') THEN
      CREATE ROLE $AppDbUser WITH LOGIN PASSWORD '$DbPass';
   ELSE
      ALTER ROLE $AppDbUser WITH PASSWORD '$DbPass';
   END IF;
END
\$\$;
SELECT 'CREATE DATABASE $AppDbName OWNER $AppDbUser'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = '$AppDbName')\gexec
GRANT ALL PRIVILEGES ON DATABASE $AppDbName TO $AppDbUser;
"@
    $sql | & psql -h $PgHost -p $PgPort -U $PgAdminUser -d postgres -v ON_ERROR_STOP=1

    $DatabaseUrl = "postgresql://${AppDbUser}:${DbPass}@${PgHost}:${PgPort}/${AppDbName}?schema=public"
    @"
PORT=3000
NODE_ENV=production
APP_URL=http://localhost:3000
APP_ORIGIN=http://localhost:3000
DATABASE_URL="$DatabaseUrl"
DATA_BACKEND_MODE="postgresql_primary"
AUTH_TOKEN_SECRET="$AuthSecret"
BACKUP_ENCRYPTION_KEY="$BackupKey"
BACKUP_DIR="./backups"
ALLOW_DEMO_RESET="false"
"@ | Set-Content -Path $EnvFile -Encoding UTF8
    Write-Host ".env created with generated database credentials and encryption secrets." -ForegroundColor Green
} else {
    Write-Host ".env already exists; keeping existing configuration." -ForegroundColor Yellow
}

# 3. Install npm packages, deploy Prisma schema, generate client, and build
Write-Host "Installing npm dependencies..." -ForegroundColor Cyan
& npm install
if ($LASTEXITCODE -ne 0) { throw "npm install failed." }

Write-Host "Running Prisma migrations & client generation..." -ForegroundColor Cyan
& npx prisma migrate deploy
if ($LASTEXITCODE -ne 0) { throw "npx prisma migrate deploy failed." }
& npx prisma generate
if ($LASTEXITCODE -ne 0) { throw "npx prisma generate failed." }

Write-Host "Building FarmerTrust ERP production bundle..." -ForegroundColor Cyan
& npm run build
if ($LASTEXITCODE -ne 0) { throw "npm run build failed." }

New-Item -ItemType Directory -Force -Path (Join-Path $ProjectRoot "backups") | Out-Null
Write-Host "Setup complete! Launch the server with scripts\windows\start-erp.bat" -ForegroundColor Green
