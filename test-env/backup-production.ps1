param(
  [Parameter(Mandatory = $true)][string]$HostName,
  [Parameter(Mandatory = $true)][string]$OutputFile,
  [string]$Database = 'postgres',
  [string]$UserName = 'postgres',
  [int]$Port = 5432
)

$ErrorActionPreference = 'Stop'
$pgDump = Get-Command pg_dump -ErrorAction SilentlyContinue
if (-not $pgDump) {
  $bundled = Join-Path $PSScriptRoot 'generated/pg-client/pgsql/bin/pg_dump.exe'
  if (Test-Path -LiteralPath $bundled) { $pgDump = Get-Item -LiteralPath $bundled }
}
if (-not $pgDump) { throw 'pg_dump が見つかりません。PostgreSQL クライアントをインストールし、bin ディレクトリを PATH に追加してください。' }

$output = [IO.Path]::GetFullPath($OutputFile)
$repo = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..')).TrimEnd([IO.Path]::DirectorySeparatorChar) + [IO.Path]::DirectorySeparatorChar
if ($output.StartsWith($repo, [StringComparison]::OrdinalIgnoreCase)) { throw '本番データをリポジトリ内に保存しないでください。OutputFile は別の場所を指定してください。' }
if (Test-Path -LiteralPath $output) { throw "出力先が既に存在します: $output" }
if (-not (Test-Path -LiteralPath (Split-Path -Parent $output))) { throw '出力先フォルダーが見つかりません。' }

$priorSslMode = $env:PGSSLMODE
try {
  $env:PGSSLMODE = 'require'
  $pgDumpPath = if ($pgDump.Source) { $pgDump.Source } else { $pgDump.FullName }
  & $pgDumpPath --host=$HostName --port=$Port --username=$UserName --dbname=$Database --format=custom --file=$output --password
  if ($LASTEXITCODE -ne 0) {
    Remove-Item -LiteralPath $output -ErrorAction SilentlyContinue
    throw "pg_dump が失敗しました (exit $LASTEXITCODE)。"
  }
  Write-Host "バックアップを保存しました: $output"
  Get-Item -LiteralPath $output | Select-Object FullName, Length, LastWriteTime
} finally {
  if ($null -eq $priorSslMode) { Remove-Item Env:PGSSLMODE -ErrorAction SilentlyContinue }
  else { $env:PGSSLMODE = $priorSslMode }
}
