$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$cli = Join-Path $root '.tmp-runtime/kaname-latest/node_modules/.bin/supabase.cmd'
$project = Join-Path $PSScriptRoot 'generated/clone-project'
$env:KANAMETER_DIR = $root -replace '\\','/'
$env:KANAME_DIR = (Join-Path $root '.tmp-runtime/kaname-latest') -replace '\\','/'
$env:SUPABASE_ANON_KEY = 'stopping'
docker compose -f (Join-Path $PSScriptRoot 'docker-compose.yml') down
if ($LASTEXITCODE -ne 0) { throw '両アプリの停止に失敗しました。' }
& $cli stop --workdir $project
if ($LASTEXITCODE -ne 0) { throw 'ローカル Supabase の停止に失敗しました。' }
