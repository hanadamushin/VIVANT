# VIVANT との連携方針

状態: **設計のみ。統合の実装はまだ始めない。** この文書の採用・修正は本人が決める。

## 1. 前提

| | 既存スケジューラ（Five Fronts ＋ 週次定期タスク） | VIVANT LOG |
|---|---|---|
| 目的 | いつやるか（予定） | 何をどれだけやったか（実績） |
| 実行環境 | claude.ai（Artifact、クラウド定期タスク） | Google Apps Script（本人限定の Web アプリ） |
| データ | Google Calendar、Artifact DB | Google Sheets |
| LLM | Claude（サブスクリプション内） | ChatGPT が Google Drive 経由でシートを読む |
| 本人の操作 | 毎晩「寝る」で起床予定を選ぶ | 毎日、達成をワンタップ。差分があるときだけ入力 |

両方とも従量課金の API とサーバーを使っていない。この性質を崩さないことを最優先にする。

## 2. 選択肢の比較

| 案 | 中身 | 良い点 | 問題点 |
|---|---|---|---|
| A. Google Sheets を共通基盤にする | 予定も実績も Sheets に置き、両方が読み書きする | 1 か所で分析できる | Five Fronts（Artifact）と定期タスクから Sheets を書く確実な手段が今は無い。予定は結局カレンダーに出す必要があり、二重管理になる |
| B. VIVANT を Five Fronts に取り込む | 実績入力も Artifact で行う | 画面が 1 つ | Sheets と ChatGPT の分析経路を失う。VIVANT の既存実装をほぼ捨てる |
| C. スケジューラを VIVANT（GAS）に移す | GAS の時間主導トリガーと CalendarApp で配分する | 完全に無料・決定的。1 つのリポジトリ | LLM の判断（暫定枠の移し替え、拠点の推定）を失う。既存の運用を壊す |
| **D. 役割分担: 予定はカレンダー、実績は Sheets（推奨）** | スケジューラは今のまま予定を作る。VIVANT は当日の予定をカレンダーから読み、実績を Sheets に書く | 両方の既存実装と運用をほぼそのまま使える。書き手が分かれるので競合しにくい | Want の定義（所要時間など）を 2 か所で持つ期間がある（フェーズ 3 で解消） |

**推奨は D。** 予定の書き手はスケジューラだけ、実績の書き手は VIVANT だけ、という境界を守る。Google Calendar が予定の、Google Sheets が実績の唯一の置き場所になる。

```mermaid
flowchart LR
  subgraph S["スケジューラ（claude.ai）"]
    W["週次: [暫定]"]
    FF["寝る: [確定]"]
  end
  GC[("Google Calendar<br/>予定")]
  subgraph V["VIVANT（GAS）"]
    UI["当日画面<br/>ワンタップ達成"]
    SH[("Google Sheets<br/>実績・メニュー")]
  end
  GPT["ChatGPT<br/>（Drive 経由で分析）"]
  W --> GC
  FF --> GC
  GC -- "読むだけ（フェーズ2）" --> UI
  UI --> SH
  SH --> GPT
  GPT -. "メニュー・目標の提案（本人が反映）" .-> SH
  SH -. "所要時間の表（フェーズ3）" .-> S
```

## 3. 段階

### フェーズ 0（この PR）
既存アプリの設計とコードを `docs/scheduler/`・`reference/scheduler/` に置く。コードの変更は無し。

### フェーズ 1: VIVANT の要件を Want としてスケジューラに入れる（設定とプロンプトのみ）
- 前線 `eiken`（英語）と `gym`（運動）の `note`、週次プロンプトのカテゴリ 3・5 を VIVANT の要件に書き換える（4 節・5 節）。
- 週目標と週 30h の上限を見直す（**本人の判断が必要**、7 節）。
- Five Fronts のコード変更は不要。

### フェーズ 2: VIVANT が当日の予定を読む
- VIVANT の `gas/Code.gs` に、当日の `[確定][英語]` `[確定][運動]` の予定を `CalendarApp.getDefaultCalendar()` で**読むだけ**の関数を足す（カレンダー ID をコードに書かない）。
- 当日画面に予定の時刻を出し、運動の予定名（例: `chocoZAP 上野`）から `location` の初期値を入れる。
- 予定と実績の対応は新しいシート `Calendar_Link`（date, event_id, category, task_ids, planned_start, planned_end, location）に記録する。既存シートには列を足さない。
- 認証: GAS に Calendar の読み取り権限が加わるため、再承認が 1 回必要。Web アプリは引き続き本人限定。

### フェーズ 3: Want の定義を Sheets に一本化する
- 新しいシート `Schedule_Wants`（DATA_MODEL.md 6 節の形）を、GAS が `Training_Menu` と所要時間の表から生成する。
- スケジューラがこれを読めるか確認する（定期タスクや Artifact から Google Drive / Sheets のコネクタで読めるか）。読めれば前線の `note` と週次プロンプトの数字を `Schedule_Wants` 参照に置き換える。
- 読めない場合の代案: 習慣型・複合型の Want だけ、GAS が `planner-core.js` を移植して決定的に `[暫定]` を置く（印は `VIVANT自動配置` とし、スケジューラからは「本人の予定」と同じく埋まっている時間に見える）。

## 4. Want の種類ごとの扱い

| 種類 | 例 | 扱い |
|---|---|---|
| プロジェクト型 | PJ-A、本業 | 今のまま（週あたり時間、LLM が配分） |
| 習慣型（毎日） | 英単語 100 語、リスニング 11 問＋復習、シャドーイング 10 分、英会話 15 分 | 1 日 1〜2 個の `[英語]` 枠にまとめる。単語は移動中に回し、移動の無い日だけ枠を置く（今の規則を引き継ぐ）。予定名に中身を書く（例: `[確定][英語] リスニング11問＋シャドー10分`） |
| 曜日別 | 月水金 筋力、火木 有酸素 40 分、土 60 分、日 ウォーキング 20 分 | `minutesByWeekday` で曜日ごとの長さを決める。LLM には「その日の長さ」だけを渡す |
| 地域依存 | 東京（上野・本郷・秋葉原）／岡崎 | 拠点の判定は今の週次・日次の仕組み（予定の場所、移動予定）を使う。拠点ごとに店と後続（シャワー／入浴）を変える |
| 複合型 | ジム → 移動 → シャワー（東京）／ジム → 帰宅 → 入浴（岡崎） | **カレンダー上は 1 つの予定**にする。今の検証処理（1 ブロック = 1 区間）をそのまま使え、途中に他の枠が割り込まない。内訳は説明欄に書く（例: `移動15 / ジム40 / 移動10 / シャワー20`）。VIVANT は運動部分の実績だけを記録する |

## 5. 複合 Want（ジム・移動・入浴）の所要時間

```
合計 = ジムまでの移動 + ジム（曜日で決まる） + シャワー/入浴までの移動 + シャワー/入浴
```

| 拠点 | ジム | 後続 | 本人が決める値 |
|---|---|---|---|
| 東京 | 上野・本郷・秋葉原の chocoZAP | 上野または秋葉原の快活CLUB でシャワー | 各店までの移動、店からシャワーまでの移動、シャワーの時間 |
| 岡崎 | 岡崎の chocoZAP | 帰宅して入浴 | 移動、入浴の時間 |

筋力の日（月・水・金）のジムの時間も未定。これらが決まるまでは、フェーズ 1 では前線の `note` に「東京の日は○分、岡崎の日は○分」と書いて運用する。

## 6. 二重登録・同期競合・目標変更への対策

### 6.1 二重登録
- **書き手を印で分ける。** スケジューラの予定は説明欄 `LifeManager自動配置`。VIVANT が将来予定を作る場合は別の印 `VIVANT自動配置` を使い、スケジューラはそれを本人の予定と同じく「埋まっている時間」として扱う（今の `isAuto` 判定のままでそうなる）。互いの予定を消さない。
- 当日の確定は「寝る」だけが行う（毎朝の定期タスクは無効化済み）。再開しない。
- 「寝る」はその日の自動配置を消してから作るので、押し直しても 1 回分に戻る。
- 残る穴: 2 台でほぼ同時に「寝る」を押した場合。対策案: Artifact DB に `locks/{日付}` を `ifVersion` 付きで書き、取れなかった側は中止する。
- 将来、作り直しではなく更新にする場合は、説明欄に `key: YYYY-MM-DD/前線/連番` を入れて、同じキーの予定を更新する。

### 6.2 同期競合
- 本人がカレンダーで `[確定]` 枠を動かすと、次の「寝る」で消される（ALGORITHM.md 5 節）。対策案: 本人が動かした枠は印を消す（= 本人の予定になる）か、タイトル先頭を `[固定]` にし、`[固定]` を削除対象から外す。
- VIVANT 側は既に `Days.revision` の楽観ロックと `LockService` で端末間の競合を防いでいる。フェーズ 2 の `Calendar_Link` も同じロックの中で書く。
- カレンダーの予定が消えても実績は消さない。実績は Sheets だけが正。

### 6.3 目標変更による過去データへの影響
- VIVANT は既に、実績を保存した日の目標を `Daily_Log.target_json` に固定している。この方式を守る（`Daily_Log` の行を並べ替え・削除しない）。
- メニューを変えるときは `Training_Menu` を書き換えてよい（記録済みの日は影響を受けない）。変更履歴が必要なら、新しいシート `Menu_History`（changed_at, weekday, task_id, before_json, after_json）に追記する。
- Five Fronts の週目標は今は上書きで、過去の週の目標が残らない。対策案: 週の初めに `weeks/{月曜の日付}` へ、その週の目標と上限を写して固定し、週の集計はその写しを使う。
- ChatGPT の分析は、常にその日の `target_json` と `actual_json` を比べる（現在の `Training_Menu` と比べない）。

## 7. 本人の判断が必要なこと

1. **時間の上限。** VIVANT の毎日の要件を時間にすると（概算、所要時間は仮定）:
   - 英語: 単語 100 語（移動中に済めば 0）＋リスニング 11 問と復習（約 30 分と仮定）＋シャドーイング 10 分＋英会話 15 分 ≒ 1 日 55 分〜1 時間 15 分 → 週 6.5〜9 時間
   - 運動: ジム 20〜60 分＋移動・シャワー/入浴（約 30〜60 分と仮定）≒ 1 日 1〜2 時間 → 週 7〜14 時間

   今の英語 3h・運動 3h を置き換えると週 7〜17 時間増え、すでに 30h を超えている合計（約 39.75h）がさらに増える。何を削るか、上限を変えるかを決める必要がある。
2. 移動・シャワー/入浴・筋力の日のジムの所要時間（5 節）。
3. 「毎晩ジム」と、スケジューラの今の規則「週 3 回」のどちらを正とするか。
4. フェーズ 2 で VIVANT にカレンダーの読み取り権限を与えてよいか。

## 8. 使わない・やらないこと

- OpenAI API / Claude API の従量課金、外部サーバー、外部 DB。
- VIVANT の既存シートへの列追加、既存行の書き換え。
- 公開リポジトリへの個人の予定、カレンダー ID、シート ID、トークンのコミット。
- スケジューラが Sheets の実績を書くこと、VIVANT が `LifeManager自動配置` の予定を書き換えること。

## 9. 再利用できる既存コード

`reference/scheduler/five-fronts/planner-core.js` は、本番（`five-fronts/index.html`）の配分処理を実行環境から切り離した版で、GAS（V8）にそのまま貼れる（モジュール構文なし、外部依存なし）。テストは `TZ=Asia/Tokyo node reference/scheduler/five-fronts/planner-core.test.js`。

| 関数 | 中身 | VIVANT での使いどころ |
|---|---|---|
| `plannerEvTimes` / `plannerBusy` | 予定から開始・終了を取り、自動配置・終日・キャンセルを除いた「埋まっている時間」を返す。「予定なし」でも埋まり扱い | フェーズ 2 で当日の予定を読むとき、フェーズ 3 で空き時間を出すとき |
| `plannerWindows` | 起床＋準備 45 分〜24:30 から、予定の前後 15 分を除いた空き枠 | フェーズ 3 で習慣型・複合型の枠を置く場所 |
| `plannerIsAuto` / `plannerIsDraft` / `plannerFrontOfSummary` | 説明欄の印とタイトルの `[暫定]` `[確定]` `[カテゴリ]` の判定 | VIVANT が `[確定][英語]` `[確定][運動]` を見つける（フェーズ 2） |
| `plannerDrafts` / `plannerReplaceTargets` | その日の暫定枠、置き換え対象（その日の自動配置） | VIVANT が予定を作る場合（フェーズ 3）、自分の印の予定だけを置き換える処理の手本 |
| `plannerWeekRemain` | 週目標 − 前日までの確定 | 週の達成見込み。フェーズ 3 で実績（Sheets）ベースに置き換えられる |
| `plannerValidate` | 案を空き枠の中に切り詰める | ChatGPT や本人が出したメニュー案を、カレンダーの空きに収める検証 |
| `plannerFallback` | 決定的な貪欲配分 | LLM を使わずに GAS だけで配分する場合の土台 |
| `plannerToCreateEvent` | `[確定][略称]`・予定なし・印・通知 5 分前の作成内容 | VIVANT が予定を作る場合の書式（印は `VIVANT自動配置` に変える） |

GAS の `CalendarApp` は Calendar API と形が違うので、渡す前にそろえる。

```js
// GAS: CalendarApp の予定を planner-core が読む形（Calendar API の event 形）にそろえる
function toApiEvent_(ev) {
  if (ev.isAllDayEvent()) return { summary: ev.getTitle(), description: ev.getDescription(), status: 'confirmed', start: { date: 'all-day' } };
  return { id: ev.getId(), summary: ev.getTitle(), description: ev.getDescription(), status: 'confirmed',
           start: { dateTime: ev.getStartTime().toISOString() }, end: { dateTime: ev.getEndTime().toISOString() } };
}
// 例: 対象日の空き枠
// const day = new Date(2026, 11, 8);
// const end = new Date(2026, 11, 9, 3);
// const events = CalendarApp.getDefaultCalendar().getEvents(day, end).map(toApiEvent_);
// const wins = plannerWindows(day, events, 10 * 60);
```

注意: planner-core は Date をスクリプトのローカル時刻で解釈する。GAS では `appsscript.json` の `timeZone` を `Asia/Tokyo` にする（スプレッドシートのタイムゾーンとは別の設定）。
