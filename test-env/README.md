# Docker 検証環境

KANAME と KANAMETER を、共有 DB から切り離したローカル Supabase に接続します。`start.ps1` は両リポジトリの migration を統合し、ローカル DB をリセットして架空の検証アカウントを作成します。既存のローカル検証データは実行のたびに消えます。

注意: 現在の両リポジトリの migration を空 DB に統合適用すると、KANAME の `20261027091735_parking_import_partial_success.sql` で停止します。これを一時除外しても、本番レコードを必要とする KANAMETER の `20261111160000_fix_fukuoka_refresh_room_unit_type.sql` で停止します。以下の空 DB 起動手順は、この履歴上の問題が解消するまで完了しません。本番コピーの検証には下の専用手順を使います。

## 起動

1. Docker Engine が利用できる Docker ランタイムを起動し、`docker info` と `docker compose version` が成功することを確認する（Rancher Desktop、Docker Desktop のどちらでも可）。
2. KANAME main worktree (`.tmp-runtime/kaname-latest`) で `npm ci` を実行する。
3. このリポジトリのルートで `powershell -ExecutionPolicy Bypass -File test-env/start.ps1` を実行する。
4. KANAMETER: <http://127.0.0.1:5176/kaname-metering/>、KANAME: <http://127.0.0.1:5177/>。両方とも `tester@local.test` / `LocalTest-2026!` でログインする。

停止は `powershell -ExecutionPolicy Bypass -File test-env/stop.ps1`。DB の再作成には再度 `start.ps1` を実行します。

`test-env/generated/` は自動生成され Git 管理から除外されます。接続先は `127.0.0.1:54321` に固定し、共有 DB の認証情報を Docker に渡しません。migration の初期マスタデータは含まれますが、共有 DB のレコードは取り込みません。

## 本番コピーのローカル検証

本番コピーを復元済みの PC では、`powershell -ExecutionPolicy Bypass -File test-env/start-copy.ps1` で再開し、`powershell -ExecutionPolicy Bypass -File test-env/stop-copy.ps1` でデータを保持して停止します。上記の `start.ps1` は DB をリセットする別の検証方式なので、本番コピーの再開には使いません。

現在のコピーは `test-env/generated/clone-project/` と Docker の `kaname-production-copy` ボリュームにあります。バックアップ本体はリポジトリ外に保管し、`.env.local` は変更しません。両アプリへ渡すのはローカル Supabase の匿名キーだけです。

このコピーでは、外部送信を避けるため `pg_cron`、`pg_net`、Vault データを復元していません。Realtime は復元DBで起動エラーになるため停止しています。Storage のメタデータはありますが、ファイル本体は DB バックアップに含まれません。ローカル Auth API による検証アカウントのログインと主要テーブルの RLS 読み取りを確認しています。ブラウザでのログインは未確認です。詳細は `production-copy-plan.md` を参照してください。

ローカル Supabase では Google OAuth を有効にしていません。両アプリとも `tester@local.test` / `LocalTest-2026!` を「ローカル検証用ログイン」に入力してください。KANAMETER の検証画面では Google ボタンを隠しています。KANAME には Google ボタンも表示されますが、検証時はその下のローカルログイン欄を使用します。Windows の bind mount で Vite がソース変更を自動検知しない場合は、該当アプリのコンテナを再起動してください。
