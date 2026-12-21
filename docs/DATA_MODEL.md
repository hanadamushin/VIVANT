# データ構造

2026-12-08 時点。置き場所は 3 つ: Google Sheets「VIVANT LOG」、Five Fronts の Artifact DB、Google Calendar。

## 1. 用語

| 用語 | 実装 |
|---|---|
| Want（プロジェクト型） | Artifact DB の前線 `projects/{id}`（`kind: "project"`）。週あたり時間で配分 |
| Want（習慣型） | 前線 `projects/{id}`（`kind: "habit"`, `habitCategory`）＋ VIVANT LOG の `Schedule_Blocks`。毎日の量で配置 |
| 複合 Want | `Schedule_Blocks.chain = "gym"`。ジム＋移動＋シャワー／入浴を 1 つの予定にする |
| 希望配分 | 前線の `weeklyTarget`（h/週）と `settings/budget.weeklyCapH`（週の上限。習慣は別枠） |
| 拠点 | `東京` `愛知` `東京→愛知` `愛知→東京` `宮崎` `その他`（`Plan_Days.region`） |

## 2. Google Sheets「VIVANT LOG」

見出しは 1 行目。日付の列（A 列）は書式なしテキスト。値は文字列で返る（`"-1"` `"TRUE"`）ので読み手で変換する。**既存の行を並べ替え・削除しない。**

### 2.1 VIVANT から引き継いだシート（列は `gas/Code.gs` と同じ）

| シート | 列 | 内容 |
|---|---|---|
| `Training_Menu` | weekday, category, task_id, name, target_json | メニュー。weekday は日曜 0〜土曜 6、毎日は -1、**追加専用は 7**（曜日の予定に入らず、記録タブの「メニューを追加」だけで選べる）。target_json のキーは words, listen, shadow, speak, weight, reps, sets, seconds, minutes, km, taken。カテゴリ `supplement`（毎日 1 項目、`{"taken":1}`）は飲んだ／飲んでいないだけを記録し、達成率に入れず日数だけ数える。有酸素マシンは時間と距離で別の行（例 `bike` と `bike_km`）にする。重量未設定は null |
| `Goals` | task_id, weight_kg | 標準重量（目標） |
| `Daily_Log` | date, task_id, category, name, status, target_json, actual_json, location, rest, updated_at | 実績。**その日の目標を target_json に一緒に保存**するので、後で目標を変えても過去の判定は変わらない |
| `Days` | date, location, rest, revision | 日ごとの店舗・休養、楽観ロック用の版 |
| `Assessments` | date, metric, value, unit | 能力評価（TOEIC、5km 走など） |
| `AI_Review` | date, period, review | ChatGPT の分析・提案 |

status: `pending`（未記録）／`done`（達成）／`modified`（予定と違う実績を入力）／`missed`（未実施）／`removed`（追加した種目を取り消した。集計しない）。

追加メニュー: その日の予定にない種目を記録タブで足すと、`task_id` を `x_元の id`（同じ日に 2 回目以降は `x_元の id_2`）にして保存する。コネクタは USER_ENTERED で書き込むので、`+` `=` `-` `@` で始まる文字列は数式になる（`+chest` が `#NAME?` になった）。id は記号で始めない。`target_json` は追加した時点の `Training_Menu` の目標（重量は `Goals`）で固定する。追加分は達成率の分母に入れず、累計（英単語・有酸素の分数・トレーニング日数など）には入れる。取り消しは行を消さず status を `removed` にする。

### 2.2 予定との連携のために足したシート

| シート | 列 | 書き手 | 内容 |
|---|---|---|---|
| `Schedule_Blocks` | weekday, category, block_id, label, minutes, short_minutes, task_ids, chain, splittable, voice, skip_on_travel, intensity, priority, order | 本人 | 習慣をカレンダーに置く単位。task_ids で Training_Menu の種目と結ぶ |
| `Schedule_Durations` | key, region, minutes, note | 本人・設定タブ | `gym_overhead`（東京 60・愛知 40）、`bath_only`（東京 45） |
| `Schedule_Plan` | date, category, block_id, minutes, short, rest, note, updated_by, updated_at | ChatGPT・本人 | 日ごとの上書き。今日より前の行は書き換えない |
| `Plan_Days` | date, region, region_source, wake, decided_at | Five Fronts | 拠点と起床予定。region_source は auto / tap / week |
| `Venues` | region, label, gym, shower, note | 本人 | 拠点ごとの店とシャワー施設。最初の行が既定 |
| `Expenses` | date, kind, amount, note | Five Fronts | 快活CLUB などの料金 |

### 2.3 初期値（`core.js` の `seed*`）

`Schedule_Blocks`:

| weekday | category | block_id | label | minutes | short |
|---|---|---|---|---|---|
| 0 | gym | gym | 軽いウォーキング | 20 | 20 |
| 1 | gym | gym | 上半身＋体幹 | 45 | 20 |
| 2 | gym | gym | 有酸素 | 40 | 20 |
| 3 | gym | gym | 下半身＋体幹 | 45 | 20 |
| 4 | gym | gym | 有酸素 | 40 | 20 |
| 5 | gym | gym | 全身筋トレ | 50 | 20 |
| 6 | gym | gym | 長時間有酸素 | 60 | 20 |
| -1 | english | listen_shadow | リスニング11問＋復習→シャドーイング | 35 | 20 |
| -1 | english | speak | 英会話（ChatGPT 音声、voice） | 15 | 10 |
| -1 | english | words | 英単語100語（splittable、移動日は移動中） | 15 | 0 |

`Training_Menu` の初期メニューは VIVANT と同じ（`README.md` の表）。

## 3. Artifact DB（Five Fronts、本人だけが読み書き）

| パス | 内容 |
|---|---|
| `projects/{id}` | 前線。name, short, color, colorId（カレンダーの色）, aliases（予定名のタグの別名）, kind（project / habit）, habitCategory, weeklyTarget, deadline, deadlineLabel, place, note, order |
| `settings/profile` | `{text}` 本人の前提（LLM に渡す自由記述） |
| `settings/budget` | `{weeklyCapH}` プロジェクト型の週の上限 |
| `settings/night` | `{lastWake, lastRegion, closedDay, closedAt}`。closedDay は最後に「寝る」で締めた日（対象日の前日）。記録タブの既定の日付はこの翌日（`core.js` の `recordDay`） |
| `settings/lastPlan` | 直近の確定 `{day, wake, region, blocks, busy, note, at}` |
| `settings/sheet` | `{id}` VIVANT LOG の ID のキャッシュ |
| `sleep/{日付}` | `{sleptAt, wakePlan, target, region}` |

## 4. Google Calendar の予定（自動で作るもの）

| 項目 | 値 |
|---|---|
| summary | `[暫定][略称] 内容` / `[確定][略称] 内容` |
| description | 1 行目 `LifeManager自動配置`。確定は `Five Fronts 自動配分 確定 YYYY-MM-DD`。習慣は内訳、`vivant: 日付 カテゴリ/ブロック tasks=…`、記録画面へのリンク |
| availability | `AVAILABILITY_FREE`（予定なし）。例外なし |
| colorId | 前線の `colorId` |
| 通知 | 5 分前のみ |

判定: 自動配置 = 説明欄に印がある。暫定 = タイトルが `[暫定]` で始まる。カテゴリ = タイトルの `[…]` を前線の short・name・aliases で照合。

## 5. 二重登録・競合・過去データを守る規則

- 予定: 「寝る」はその日（0:00〜24:30 開始）の自動配置を消してから作る（押し直しても 1 回分）。本人の予定と翌日早朝の枠は消さない。
- 実績: 保存前に `Days.revision` を読み直し、画面を開いた時と違えば保存しない（別の端末で更新された）。同じ日の `Daily_Log` 行は (date, task_id) で照合して上書きし、新しい行（追加した種目など）は末尾に足す。同じ日の行が連続している必要はない。行は消さない。
- 目標の変更: `Training_Menu` `Goals` を変えても、記録済みの日は `Daily_Log.target_json` で判定する。
- `Schedule_Plan` は未来の行だけを書き換える。
- スプレッドシートの書き手はシートごとに 1 つ（ARCHITECTURE.md 3 章）。コネクタの権限では守れないので、規則として守る。
