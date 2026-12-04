$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$cli = Join-Path $root '.tmp-runtime/kaname-latest/node_modules/.bin/supabase.cmd'
$project = Join-Path $root 'test-env/generated'
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { throw 'Docker CLI が見つかりません。Docker Engine が利用可能な環境を用意してください。' }
if (-not (Test-Path $cli)) { throw 'KANAME main worktree で npm ci を実行してください。' }
docker info --format '{{.ServerVersion}}' | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Docker Engine に接続できません。Docker ランタイムと docker context を確認してください。' }
node (Join-Path $PSScriptRoot 'prepare.mjs')
if ($LASTEXITCODE -ne 0) { throw '検証環境の生成に失敗しました。' }
Push-Location $project
try {
  & $cli start -x vector,logflare
  if ($LASTEXITCODE -ne 0) { throw 'Supabase の起動に失敗しました。' }
  & $cli db reset --local
  if ($LASTEXITCODE -ne 0) { throw 'ローカル migration の適用に失敗しました。' }
  $statusText = (& $cli status -o json) -join "`n"
  if ($LASTEXITCODE -ne 0) { throw 'ローカル Supabase の接続情報を取得できません。' }
  $status = $statusText | ConvertFrom-Json
  $env:LOCAL_SUPABASE_URL = 'http://127.0.0.1:54321'
  $env:LOCAL_SERVICE_ROLE_KEY = $status.SERVICE_ROLE_KEY
  if (-not $env:LOCAL_SERVICE_ROLE_KEY -or -not $status.ANON_KEY) { throw 'ローカル API キーが見つかりません。' }
  node (Join-Path $PSScriptRoot 'seed-user.mjs')
  if ($LASTEXITCODE -ne 0) { throw '検証アカウントの作成に失敗しました。' }
  $env:KANAMETER_DIR = ($root -replace '\\','/')
  $env:KANAME_DIR = ((Join-Path $root '.tmp-runtime/kaname-latest') -replace '\\','/')
  $env:SUPABASE_ANON_KEY = $status.ANON_KEY
  docker compose -f (Join-Path $PSScriptRoot 'docker-compose.yml') up -d
  if ($LASTEXITCODE -ne 0) { throw '両アプリの起動に失敗しました。' }
  Write-Host 'KANAMETER: http://127.0.0.1:5176/kaname-metering/'
  Write-Host 'KANAME:    http://127.0.0.1:5177/'
  Write-Host 'ログイン: tester@local.test / LocalTest-2026!'
} finally {
  Pop-Location
  Remove-Item Env:LOCAL_SERVICE_ROLE_KEY -ErrorAction SilentlyContinue
}
