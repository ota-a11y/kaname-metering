$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$cli = Join-Path $root '.tmp-runtime/kaname-latest/node_modules/.bin/supabase.cmd'
$env:KANAMETER_DIR = ($root -replace '\\','/')
$env:KANAME_DIR = ((Join-Path $root '.tmp-runtime/kaname-latest') -replace '\\','/')
$env:SUPABASE_ANON_KEY = 'stopping'
docker compose -f (Join-Path $PSScriptRoot 'docker-compose.yml') down
Push-Location (Join-Path $root 'test-env/generated')
try { & $cli stop } finally { Pop-Location }
