# 2026-12-14 作業引き継ぎ

## 対象リポジトリ

- KANAMETER: `C:\dev\Codex\kaname-metering`、GitHub `ota-a11y/kaname-metering`
- KANAME: `C:\dev\Codex\kaname-metering\.tmp-runtime\kaname-latest`、GitHub `SKhousing-co-Ltd/Test`

## 今回の実装

- KANAMETERの電気代増額分: 仕入の手入力／KANAMEISAI明細参照、電気契約、処理月オフセット（前々月・前月・当月）を設定モーダルに追加。契約候補は「契約名 / 請求元名」。2026年12月分の手入力値と参照値を項目ごとに比較できる。保存時の一致強制は解除し、参照明細がない月は手入力値を使用する。
- KANAMEISAI明細は共通DBの `choho.contracts`、`choho.processing_logs`、`choho.journal_entries` から読む。ビルは `kaname_asset_id` を優先し、未設定なら共通の `asset_code` で照合する。福岡の建物コード20には有効な電気契約が1件あり、修正後の条件で該当することを確認した。
- KANAMEのセキュリティカード管理: 料金一覧、3区分、行編集、テナント請求連携、敷金精算、契約候補の階順など。請求・入金明細、スポット発行の表示も今回の変更対象。

## DB反映

- KANAMETERの `20261214120000`、`130000`、`140000`、`150000` を本番DBに個別適用済み。`120000` で作った `public.kanameisai_utility_detail` は現在の参照経路では未使用。実データは `choho` 側を直接参照する。
- KANAMEの `20261214090000`、`100000`、`110000` は本番DBに適用済み。
- KANAME側のローカルmigration履歴は本番とずれているため、DB変更を追加する際はリモート履歴を確認し、対象migrationだけを適用する。

## 次回確認すること

- KANAMETER: ログインした画面で福岡の「契約名 / 請求元名」候補、設定保存、明細参照の値、2026年12月分の差異を確認する。特に `choho.journal_entries.amount` が税込請求額に該当するか、対象期間と使用量が手入力値と一致するかを確認する。
- KANAME: セキュリティカードのスポット発行、敷金精算、請求日の実操作を確認する。画面上の操作確認は未実施。
- 両リポジトリの作業ディレクトリには以前の一時ファイルやログがある。実装ファイル以外をコミットしない。

## 検証

- KANAMETER: `npm run build`、`node --test src/lib/surchargePurchaseSource.test.mjs` 成功。
- KANAME: `npm run build`、`npm test` 成功。
