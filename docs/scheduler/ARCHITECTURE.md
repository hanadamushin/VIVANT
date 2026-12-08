# 既存スケジュール管理アプリ（Five Fronts）の全体構成

2026-12-08 時点。VIVANT と連携させる既存アプリの構成を、実装に即して書く。コードは `reference/scheduler/` にある。

## 1. 構成要素

既存アプリは 1 つのプログラムではなく、**Google Calendar を共有の状態として使う 2 つの部品**でできている。

| 部品 | 実行環境 | いつ動くか | 役割 |
|---|---|---|---|
| **週次スケジュール暫定**（定期タスク） | Claude のクラウド定期タスク（Routines / Scheduled）。Google Calendar・Google Sheets・Google Drive のコネクタ（Sheets・Drive は VIVANT 連携の準備で、まだ使っていない） | 毎週日曜 19:49（自動） | 来週 7 日分の `[暫定]` 枠を作る |
| **Five Fronts**（Web アプリ） | claude.ai Artifact（単一 HTML）。Artifact DB・Google Calendar コネクタ・Claude 呼び出し（`sample`）を使う | 毎晩、本人が「寝る」を押したとき | 起床予定を受け取り、その日の枠を `[確定]` させる。前線（= Want）の設定画面 |
| Google Calendar | Google | — | 予定の唯一の置き場所。本人はカレンダーで予定を見る |
| Artifact DB | claude.ai（本人のみ読み書き） | — | 前線の設定、週の上限、最後の起床予定、直近の確定結果 |

以前は「当日スケジュール確定」という**毎朝の定期タスク**もあったが（`reference/scheduler/routines/daily-confirm-morning.retired.md`）、「寝る」と役割が重なり二重登録の原因になるため、2026-12-07 に停止した。現在、当日の確定は「寝る」だけが行う。

```mermaid
flowchart LR
  subgraph Claude["claude.ai（サブスクリプション内）"]
    W["週次スケジュール暫定<br/>（日曜夜・自動）"]
    FF["Five Fronts<br/>「寝る」ボタン"]
    DB[("Artifact DB<br/>projects / settings / sleep")]
  end
  GC[("Google Calendar")]
  U(["本人"])
  W -- "来週の予定を読む / [暫定] を作る" --> GC
  FF -- "その日の予定を読む / 自動配置を消して [確定] を作る" --> GC
  FF <--> DB
  U -- "起床予定を選ぶ・前線を編集" --> FF
  U -- "予定を見る・手で予定を入れる" --> GC
```

## 2. 予定のライフサイクル

```
（本人の予定）  ← 手で入れる。自動処理は一切触らない
（空き時間）
   │ 日曜夜: 週次定期タスク
   ▼
[暫定][カテゴリ] 内容   説明欄に「LifeManager自動配置」
   │ 前夜〜当日: 「寝る」
   ▼
[確定][カテゴリ] 内容   説明欄に「LifeManager自動配置」「Five Fronts 自動配分 確定 YYYY-MM-DD」
```

- 自動で作る予定はすべて「予定なし」（availability: free / transparent）、通知 5 分前。
- 自動で作った予定かどうかは **説明欄の印** で判定する（タイトルでは判定しない）。
- 「寝る」はその日（0:00〜翌 0:30 に始まるもの）の自動配置を、暫定・確定ともに消してから作り直す。

## 3. 認証と Google Calendar の読み書き

| 部品 | 認証 | 読む | 書く |
|---|---|---|---|
| 週次定期タスク | claude.ai の Google Calendar コネクタ（OAuth は claude.ai が管理） | 来週の全予定 | `[暫定]` の作成、前の週の `[暫定]` の削除 |
| Five Fronts | 同じコネクタを Artifact から `claude.use("mcp")` で呼ぶ。本人が初回に許可 | 対象日 0:00〜翌 3:00、週の初日〜対象日 | 自動配置の削除、`[確定]` の作成 |

- アプリのコードはトークンもカレンダー ID も持たない。対象は本人の既定のカレンダー。
- Five Fronts が使うツールは `list_events` / `create_event` / `delete_event` のみ。既存予定の更新（update）は使わない。
- 「双方向同期」の実態: 既存アプリは、カレンダーの全予定を読み、自分の予定だけを書く。本人がカレンダーで行った変更（予定の追加・移動）は、次の「寝る」または次の週次実行で読み直されて反映される。常駐の同期処理や Webhook はない。

## 4. 費用と外部依存

- OpenAI API / Claude API の従量課金は使わない。LLM はすべて claude.ai のサブスクリプション内（定期タスク、Artifact の `sample`）。
- サーバー、DB サービス、ホスティングは使わない。
- Claude 呼び出しに失敗したときは、決定的な配分（fallback）で登録を続ける。

## 5. 画面（Five Fronts）

- 上部: 日付
- 中央: 「寝る」ボタン → 起床予定の選択（今日／明日の切り替え、7:00〜13:00 の 30 分刻み、任意の時刻）→ 登録の進行表示 → その日の配分結果
- 「直近の確定」: 最後に確定した日の一覧
- 「前線」: 各前線の週目標・期限。タップで編集。「本人の前提」（生活の前提の自由記述）の編集
- 文字入力が要るのは前線の編集だけ。毎晩の操作はタップのみ。
