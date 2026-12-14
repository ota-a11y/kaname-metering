# 電気代増額分のKANAMEISAI明細参照

KANAMETERは、共通DBの `choho.buildings`・`choho.contracts` にある同じビル・帳票分類「電気」の有効な契約を候補にする。ビルは `kaname_asset_id` があればそれを使い、未設定ならKANAMEと共通の建物コード `asset_code` で照合する。
仕入の参照値は、KANAMEISAIが保存済みの `choho.journal_entries` と `choho.processing_logs` から読み取る。

| 列 | 内容 |
| --- | --- |
| 契約 | `choho.contracts.id` |
| 処理月 | `choho.processing_logs.year`・`month` |
| 対象期間 | `choho.journal_entries.period_start`・`period_end` |
| 仕入使用量 | `choho.journal_entries.usage_amount` |
| 税込請求額 | `choho.journal_entries.amount` |

設定モーダルでは、手入力と明細から参照を選ぶ。明細参照時の処理月は、KANAMETERの請求月から前々月・前月・当月のいずれかを選ぶ。
手入力値は既存の `meter_reading_month_surcharge` に残す。明細がない月は手入力値を使い、明細が届いた月は参照値を使う。差異は確認できるが、設定保存の条件にはしない。
2026年12月分の比較結果は設定モーダルに表示する。明細がない月は参照値として手入力値を使わず、計算値を未確定にする。

同じ契約・処理月の明細が複数ある場合は自動合算せず確認を求める。
