$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$cli = Join-Path $root '.tmp-runtime/kaname-latest/node_modules/.bin/supabase.cmd'
$project = Join-Path $PSScriptRoot 'generated/clone-project'
if (-not (Test-Path (Join-Path $project 'supabase/config.toml'))) { throw '復元済みローカルプロジェクトが見つかりません。' }
if (-not (Test-Path $cli)) { throw 'KANAME の Supabase CLI が見つかりません。' }
docker info --format '{{.ServerVersion}}' | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Docker Engine に接続できません。' }

& $cli start --workdir $project -x realtime,vector,logflare | Out-Null
if ($LASTEXITCODE -ne 0) { throw '本番コピーのローカル Supabase 起動に失敗しました。' }
$statusText = (& $cli status --workdir $project -o json) -join "`n"
if ($LASTEXITCODE -ne 0) { throw 'ローカル Supabase の状態を取得できません。' }
$status = $statusText | ConvertFrom-Json
if (-not $status.ANON_KEY) { throw 'ローカル匿名キーが見つかりません。' }
$env:LOCAL_ANON_KEY = $status.ANON_KEY
try {
  node (Join-Path $PSScriptRoot 'verify-local-login.mjs')
  if ($LASTEXITCODE -ne 0) { throw '復元済みDBの検証アカウントでログインできません。' }
} finally {
  Remove-Item Env:LOCAL_ANON_KEY -ErrorAction SilentlyContinue
}

$env:KANAMETER_DIR = $root -replace '\\','/'
$env:KANAME_DIR = (Join-Path $root '.tmp-runtime/kaname-latest') -replace '\\','/'
$env:SUPABASE_ANON_KEY = $status.ANON_KEY
docker compose -f (Join-Path $PSScriptRoot 'docker-compose.yml') up -d
if ($LASTEXITCODE -ne 0) { throw '両アプリの起動に失敗しました。' }

Write-Host 'KANAMETER: http://127.0.0.1:5176/kaname-metering/'
Write-Host 'KANAME:    http://127.0.0.1:5177/'
Write-Host 'ローカル検証アカウント: tester@local.test'
