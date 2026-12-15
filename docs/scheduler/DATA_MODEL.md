# データ構造（Want・予定・設定）

例: `reference/scheduler/data/projects.example.json`

## 0. 用語の対応

VIVANT 側で「Want」と呼んでいるものは、Five Fronts では **前線（front / project）** という名前で実装されている。以下、既存の実装は「前線」、連携後の拡張は「Want」と書く。

| VIVANT 側の呼び方 | Five Fronts の実装 |
|---|---|
| Want | 前線（Artifact DB `projects/{id}`） |
| 希望配分 | 前線の `weeklyTarget`（週あたり時間）と週の上限 `settings/budget.weeklyCapH` |
| 優先度 | 専用の項目は無い（2 節） |
| 制約条件 | 前線の `place`・`note`、アプリ全体の定数、カレンダーの読み方の規則 |

## 1. 前線（Artifact DB `projects/{id}`）

| 項目 | 型 | 意味 | 使われ方 |
|---|---|---|---|
| `id` | 文字列（ドキュメント ID） | `projA`, `eiken`, `gym` など | LLM の出力 `front`、カレンダーの色 |
| `name` | 文字列 | 表示名 | カテゴリ照合（タイトルの `[...]`） |
| `short` | 文字列 | 略称。予定名の `[ ]` に入る | カテゴリ照合、予定名 |
| `weeklyTarget` | 数値（時間） | 週の目標 | 今週の残り・1 日あたりの計算 |
| `deadline` | `YYYY-MM-DD` または null | 期限 | LLM に「あと N 日」として渡す |
| `deadlineLabel` | 文字列 | 期限の中身 | 表示、LLM |
| `place` | 文字列 | 場所の制約（例: 「研究所のみ」） | LLM はその場所にいる枠にだけ置く。fallback は空でない前線を使わない |
| `note` | 文字列 | 今の重点、ブロックの長さ、予定名の付け方 | LLM（200 字まで） |
| `color` | `#rrggbb` | 画面の色 | 画面のみ。カレンダーの色は別表 `CAL_COLOR` |
| `order` | 数値 | 表示順 | 表示のみ |

## 2. 優先度・希望配分・制約の実際

- **希望配分**: `weeklyTarget`（h/週）。合計が `weeklyCapH`（現在 30h）を超えると画面に超過を表示するが、自動で削りはしない。週次プロンプトは「副業 → 本業 の順に削る」。
- **優先度**: 数値の優先度は無い。実際の優先は次で決まる。
  1. 週次プロンプト内のカテゴリの並びと文言（「PJ-A を最優先」など）
  2. 日次の LLM への指示「期限が近い前線を優先」と各前線の `note`
  3. fallback では「今日の割り当て残りが多い前線」から
- **制約**:
  - アプリ全体: 準備 45 分、余白 15 分、1 日の終わり 24:30、ブロック 15〜120 分、昼食・夕食の空け、10:00 前に置かない（週次）、研究所勤務の時間に置かない（週次）
  - 前線ごと: `place`、`note`（例: 「移動がない日だけ枠を置く」「拠点の店名を入れる」）
  - カレンダー: 「予定なし」の予定も埋まっている時間として扱う

## 3. 予定（Google Calendar のイベント）

| 項目 | 自動で作る予定の値 |
|---|---|
| `summary` | `[暫定][略称] 内容` または `[確定][略称] 内容` |
| `description` | 1 行目 `LifeManager自動配置`。Five Fronts の確定は 2 行目 `Five Fronts 自動配分 確定 YYYY-MM-DD`、3 行目に配分の考え方 |
| `availability` / `transparency` | `AVAILABILITY_FREE` / `transparent`（例外なし） |
| `colorId` | projB 3, projA 2, work 6, research 11, eiken 9, reading 5, gym 4, side 8 |
| 通知 | ポップアップ 5 分前のみ |

判定規則:

- 自動配置 = 説明欄に `LifeManager自動配置` または `Five Fronts 自動配分` を含む
- 暫定 = タイトルが `[暫定]` で始まる
- カテゴリ = タイトルの `[...]`（`[暫定]` `[確定]` を除く）を略称・名前・別名表で照合

## 4. 設定と記録（Artifact DB）

| パス | 内容 |
|---|---|
| `settings/profile` | `{text}` 本人の前提（生活リズム・固定予定・制約）。毎回 LLM に渡す。個人情報なので公開しない |
| `settings/budget` | `{weeklyCapH}` 週に使える時間 |
| `settings/night` | `{lastWake: "HH:MM"}` 前回の起床予定（次回の初期値） |
| `settings/lastPlan` | `{day, wake, blocks:[{s,e,front,title}], busy:[{title,s,e}], note, at}` 直近の確定 |
| `sleep/{YYYY-MM-DD}` | `{sleptAt, wakePlan, target}` 就寝記録。日付は「現在 − 5 時間」の日 |

権限は本人のみ読み書き（`[{path:"", read:"owner", write:"owner"}]`）。

## 5. VIVANT 側のデータ（参考: `gas/Code.gs`）

| シート | 列 | 連携での役割 |
|---|---|---|
| `Training_Menu` | weekday(-1=毎日, 0=日〜6=土), category(english/gym), task_id, name, target_json | Want の中身（何をどれだけ） |
| `Daily_Log` | date, task_id, category, name, status, target_json, actual_json, location, rest, updated_at | 実績。目標はその日の行に固定される |
| `Days` | date, location, rest, revision | その日の拠点、楽観ロック |
| `Goals` | task_id, weight_kg | 標準重量 |
| `Assessments` / `AI_Review` | — | 分析用 |

注意: `setup()` は既存シートの列が定義と違うと例外を出す。**既存シートに列を足さず、連携用のデータは新しいシートに置く**。

## 6. 連携用の拡張案（未実装）

方針は `INTEGRATION.md`。新しいデータはすべて**新しいシート**に置き、既存シート（`Training_Menu` `Daily_Log` `Days` `Goals` など）の列は変えない。

### 6.1 拠点（Five Fronts の DB、書ければ Sheets `Plan_Days` にも）

「寝る」で本人が選ぶ。

| 項目 | 型 | 値 |
|---|---|---|
| `date` | `YYYY-MM-DD` | 対象日 |
| `region` | 文字列 | `東京` / `愛知` / `東京→愛知` / `愛知→東京` / `その他` |
| `region_source` | 文字列 | `auto`（推定のまま）/ `tap`（本人が押し直した） |
| `wake` | `HH:MM` | 起床予定 |
| `decided_at` | 日時 | 「寝る」を押した時刻 |

Five Fronts の DB では `days/{YYYY-MM-DD}` に置く想定。移動日の拠点の境目は、カレンダーの移動予定の開始・終了時刻で決める（`region` には持たない）。

### 6.2 日ごとの予定量（Sheets `Schedule_Plan`、新規）

ChatGPT が実績を見て書き、本人が確認する。スケジューラは読むだけ。

| 列 | 型 | 意味 |
|---|---|---|
| `date` | `YYYY-MM-DD` | 対象日 |
| `want_id` | 文字列 | `english` / `gym` など |
| `minutes` | 数値 | その日の時間（ジムは移動・シャワーを含まない、ジム部分だけ） |
| `rest` | 真偽 | その日は置かない |
| `overlap_listening` | 真偽 | ジムにリスニングの聞き流しを重ねる（有酸素・ウォーキングの日のみ） |
| `note` | 文字列 | 予定名に入れる内容（例: `有酸素40分`、`リスニング11問＋シャドー10分`） |
| `updated_by` | 文字列 | `chatgpt` / `本人` |
| `updated_at` | 日時 | 更新時刻 |

規則: 今日より前の行は書き換えない（過去の計画を残す）。同じ `date` × `want_id` は 1 行。

### 6.3 所要時間の表（Sheets `Schedule_Durations`、新規）

本人が決める固定値。複合 Want の組み立てに使う。値が `null` の間は、スケジューラが仮の値を使い、その旨を要約に書く。

| 列 | 例 | 意味 |
|---|---|---|
| `key` | `travel:上野→ジム` | 区間や行為の名前 |
| `region` | `東京` | 拠点 |
| `minutes` | `null`（未定） | 分 |

初期の行（値はすべて未定）: 各店（上野・本郷・秋葉原・岡崎）までの移動、店から快活CLUB（上野・秋葉原）までの移動、シャワー（**30 分で確定**。実際は 20 分程度）、愛知の帰宅と入浴、筋力の日のジムの標準時間。

### 6.4 Want の拡張（スケジューラ側）

既存の前線は「週あたり時間」しか表せない。習慣型・複合型を表すため、前線に次の項目を足す。既存の前線は `kind: "project"` としてそのまま扱える。

```jsonc
{
  "id": "gym",
  "kind": "composite",            // project | habit | composite
  "short": "運動",                 // カレンダーの [ ] に入る略称
  "budget": "habit",              // project（週 30h の上限）| habit（習慣の上限、INTEGRATION.md 7 節）
  "daily": true,                  // 毎日置く（毎晩ジム）。休みは Schedule_Plan.rest
  "window": ["18:00", "24:00"],   // 置いてよい時間帯
  "minutesFrom": "Schedule_Plan", // なければ Training_Menu の曜日別の標準
  "regionChains": {               // 拠点ごとの組み立て（分は Schedule_Durations）
    "東京": ["travel:店", "gym", "travel:店→快活CLUB", "shower"],
    "愛知": ["travel:店", "gym", "travel:帰宅", "bath"],
    "その他": null                 // 置かない
  },
  "venues": { "東京": ["上野", "秋葉原", "本郷"], "愛知": ["岡崎"] },
  "overlap": { "with": "english.listening_review", "when": "cardio|walk", "flag": "Schedule_Plan.overlap_listening" },
  "vivantTaskIds": ["cardio", "walk", "chest", "lat", "leg", "push", "calf", "squat", "plank"],
  "priority": 2                   // 小さいほど優先。上限を超えたときに削る順
}
```

カレンダーには複合 Want を 1 つの予定として置き、説明欄に内訳（`移動10 / ジム40 / 移動5 / シャワー30`）を書く。
