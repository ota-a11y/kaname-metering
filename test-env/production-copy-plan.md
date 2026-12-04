# 本番データのコピーを使う検証環境

## 現在の起動手順との違い

`start.ps1` は空のローカル DB に全 migration を適用してから架空のユーザーを作る。これは本番データのコピーを復元する手順ではない。コピーを使うときは、取得時点を記録した DB バックアップを隔離環境へ復元し、その時点より後の変更だけを適用する。既存の `start.ps1` にバックアップを渡したり、復元後に `db reset` を実行したりしない。

空 DB への統合 migration replay は現状失敗する。`20260824021200_prevent_cross_facility_parking_unit_reuse.sql` が関数定義を変更した後、`20261027091735_parking_import_partial_success.sql` が変更前の定義を要求する。また、この migration を一時除外しても、`20261111160000_fix_fukuoka_refresh_room_unit_type.sql` が本番レコードを要求して停止する。いずれもログで再現済み。SK 側のファイルは変更していない。

## 複製前に確定する情報

1. バックアップの取得日時、Postgres バージョン、形式、対象スキーマ、migration 履歴。
2. DB 以外に必要な Storage オブジェクトの範囲。DB バックアップにはファイル本体が含まれない。
3. 個人情報と契約情報の匿名化対象、識別子の対応関係を保つ方法、保管場所、削除期限。
4. Auth のユーザーを複製するか、検証専用ユーザーへ置き換えるか。実ユーザーへの通知を止める。
5. Edge Functions、外部サービス、スケジュール実行をどこまで検証するか。

## 復元時の順序

1. バックアップと検証専用の認証情報を Git 管理外の保管場所に置く。
2. ネットワーク送信と cron を無効化した隔離先を用意する。migration に `pg_cron` と `pg_net` による外部呼び出しがあるため、復元後のジョブを点検する。
3. バックアップを復元し、スキーマ・行数・主要な参照整合性を取得元のスナップショットと照合する。
4. 匿名化を実施し、実メールアドレス、電話番号、外部 ID、文書内容、認証情報が検証環境に残っていないことを確認する。
5. 必要な後続 migration のみを適用し、適用前後のスキーマを比較する。
6. アプリをローカル API に接続し、権限別のログイン、参照、更新、帳票、Storage、Edge Functions を検証する。
7. 使用後にコピー、バックアップ、Storage ファイルを決めた期限で削除する。

## 外部接続の候補

KANAME の Edge Functions には desknet's、AppSuite、Bill One、Adobe PDF Services への連携がある。migration には AppSuite の同期など `cron.schedule` と `net.http_post` がある。本番コピーを起動する前にジョブを無効化し、検証専用の接続先を用意するまで本番用 secret を渡さない。

Storage は少なくとも `floor-plans`、契約文書、ユーザーフィードバックで使用される。DB 内の `storage.objects` メタデータと実ファイルを別々に扱う。

## 2026-12-02 時点の実施状況

PostgreSQL 17.6 の論理バックアップを取得済み。バックアップはリポジトリ外の `%LOCALAPPDATA%/kaname-backups/` に保管している。`pg_restore` で Docker の隔離DBに復元し、Auth 15 件、Storage メタデータ 139 件、public テーブル 182 件を確認した。KANAME の migration 362 件は取得時点で適用済み、KANAMETER の未適用 4 件をローカルコピーへ適用した。検証専用の従業員と Auth ユーザーを追加し、ローカル Auth API でログインに成功した。

`start-copy.ps1` と `stop-copy.ps1` でデータを保持して再開・停止できる。両アプリの HTTP 応答は 200。ブラウザを使用した画面上のログイン検証は未実施。`pg_cron`、`pg_net`、Vault データ、Realtime、Storage ファイル本体はこの環境に含めていない。匿名化は未実施なので、バックアップとローカルDBは本番データとして扱う。

2026-12-02 の CLI 検証では、`tester@local.test` の Auth ログインが成功し、プロフィールは `admin` / `active`、初回パスワード変更は不要だった。RLS を通した読み取り結果は `asset_master` 72 件、`asset_meter` 953 件、`meter_reading_month` 48 件。`asset_hotel_utility_allocation_setting` はテーブルが存在し、レコードは 0 件。両アプリの URL は HTTP 200。Rancher Desktop の bind mount は両方とも `/app` に解決され、コンテナ内 `npm ci` は 14 秒と 28 秒で完了した。`docker stats --no-stream` の全コンテナ合計は約 1324 MiB（8 GB 制限内）。

残る検証は、画面上のログイン、主要な登録・更新・帳票の実操作、Storage ファイルの取得、Realtime を使う機能、外部連携。ユーザーの希望により、エージェントはブラウザ操作を行わない。
