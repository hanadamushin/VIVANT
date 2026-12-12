# ChatGPT による実績分析・管理

ChatGPT は Google Drive 連携で「VIVANT LOG」を読み書きする。API の従量課金は使わない。この文書は ChatGPT への指示として、そのまま渡せる形で書いている。

## 1. 役割の線引き

| 担当 | やること | やらないこと |
|---|---|---|
| ChatGPT | 実績の分析、週次レビュー、`AI_Review` への記入、`Schedule_Plan`（日ごとの量・休み・短縮）の記入、メニュー・目標の変更の**提案** | `Daily_Log` `Days` `Plan_Days` `Expenses` を書き換える、今日より前の `Schedule_Plan` を変える、Google Calendar を操作する、`Training_Menu` `Goals` を本人の承認なしに変える |
| Five Fronts | 予定の生成（「寝る」）、実績の記録 | メニューの変更、分析 |
| 本人 | メニュー・目標の決定、提案の承認 | |

## 2. 週次レビュー（毎週）

1. `Daily_Log` から直近 7 日と直近 4 週を読む。`status` が `pending` の行は「未記録」として扱い、達成率の分母に入れない。`Days.rest` が TRUE の日の運動も分母に入れない。
2. 集計する:
   - 英語: 単語の語数、リスニング問題数、シャドーイング分、英会話分（目標比）
   - 運動: トレーニング日数、種目ごとの重量・回数・セット（`actual_json`）、有酸素の分
   - 未実施（`missed`）が続いている項目、未記録の日
   - `Expenses` の快活CLUB の月間料金
3. 判定は必ずその日の `target_json` と `actual_json` を比べる。現在の `Training_Menu` と比べない（目標を変えても過去の判定を変えないため）。
4. `AI_Review` に 1 行追記する: `date`（レビュー日）、`period`（例 `2026-12-07..2026-12-13`）、`review`（下の形式）。
5. 来週の調整が要るなら `Schedule_Plan` に未来の日付の行を書く（3 章）。メニューや目標そのものの変更は提案に留める（4 章）。

`review` の形式（短く）:

```
達成率: 英語 xx%（記録 n 日）/ 運動 xx%（記録 n 日）
良かった点: …
課題: …（数字で）
来週の調整: Schedule_Plan に書いた内容 / 本人に承認を求める提案
```

## 3. Schedule_Plan の書き方（日ごとの量の調整）

Five Fronts は「寝る」のときにこのシートを読み、その日の習慣の枠の長さ・休み・短縮に反映する。

| 列 | 書き方 |
|---|---|
| date | `YYYY-MM-DD`（今日より後の日付だけ） |
| category | `gym` / `english` など（Schedule_Blocks の category） |
| block_id | 空欄ならそのカテゴリ全体。特定のブロックだけなら `gym` / `listen_shadow` / `speak` / `words` |
| minutes | その日の長さ（分）。ジムは移動・シャワーを含まないジム部分だけ |
| short | TRUE で短縮メニュー（`Schedule_Blocks.short_minutes`） |
| rest | TRUE でその日は置かない（休養） |
| note | 予定名に添える内容（例 `有酸素40分＋リスニング聞き流し`） |
| updated_by | `chatgpt` |
| updated_at | 書いた日時（ISO 8601） |

規則:
- 毎日高強度にしない。筋力・有酸素・休養を組み合わせ、同じ部位の高強度を連続させない。
- 睡眠を削る提案をしない。時間が足りない日は短縮か休養にする。
- 負荷（重量・回数）を自動で上げない。上げる場合は 4 章の提案にする。

## 4. メニュー・目標の変更の提案

`Training_Menu` `Schedule_Blocks` `Goals` を変えたいときは、`AI_Review` に提案として書き、本人の承認を待つ。本人が承認したら本人（または本人の指示を受けた ChatGPT）が変更する。変更しても過去の `Daily_Log` は変えない。

提案の例: 「チェストプレス 20kg × 10 × 3 を 3 回連続で達成。22.5kg に上げることを提案（承認されたら Goals の chest を 22.5 に）」

## 5. 能力評価

TOEIC・TOEFL・5km 走などは `Assessments` に `date, metric, value, unit` で記録する（例 `2026-12-20, 5km走, 28:30, mm:ss`）。月次レビューで推移を見る。
