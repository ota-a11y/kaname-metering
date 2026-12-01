# Docker 検証環境

KANAME と KANAMETER を、共有 DB から切り離したローカル Supabase に接続します。`start.ps1` は両リポジトリの migration を統合し、ローカル DB をリセットして架空の検証アカウントを作成します。既存のローカル検証データは実行のたびに消えます。

## 起動

1. Docker Desktop をインストールして起動する。
2. KANAME main worktree (`.tmp-runtime/kaname-latest`) で `npm ci` を実行する。
3. このリポジトリのルートで `powershell -ExecutionPolicy Bypass -File test-env/start.ps1` を実行する。
4. KANAMETER: <http://127.0.0.1:5176/kaname-metering/>、KANAME: <http://127.0.0.1:5177/>。両方とも `tester@local.test` / `LocalTest-2026!` でログインする。

停止は `powershell -ExecutionPolicy Bypass -File test-env/stop.ps1`。DB の再作成には再度 `start.ps1` を実行します。

`test-env/generated/` は自動生成され Git 管理から除外されます。接続先は `127.0.0.1:54321` に固定し、共有 DB の認証情報を Docker に渡しません。migration の初期マスタデータは含まれますが、共有 DB のレコードは取り込みません。
