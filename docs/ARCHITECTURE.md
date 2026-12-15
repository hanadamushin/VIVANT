# システム全体構成

2026-12-08 時点。スケジュール管理（Five Fronts）に VIVANT LOG の記録機能を統合した構成。

## 1. 結論

サーバーも従量課金の API も持たない。**予定は Google Calendar、実績とメニューは Google Sheets、前線（プロジェクト型の Want）と画面の設定は Five Fronts の DB** に置き、書き手を分ける。

```mermaid
flowchart LR
  subgraph Claude["claude.ai（サブスクリプション内）"]
    FF["Five Fronts（Artifact）<br/>予定・記録・設定の 3 タブ"]
    W["週次スケジュール暫定<br/>（クラウド定期タスク・日曜 19:49）"]
    DB[("Artifact DB<br/>前線・本人の前提・直近の確定")]
  end
  GC[("Google Calendar<br/>予定")]
  GS[("Google Sheets「VIVANT LOG」<br/>メニュー・実績・拠点・所要時間")]
  GPT["ChatGPT<br/>（Google Drive 連携）"]
  U(["本人"])
  U -- "寝る（拠点・起床）／記録をタップ" --> FF
  U -- "予定を見る" --> GC
  FF <--> DB
  FF -- "読む・[確定] を書く" --> GC
  W -- "読む・[暫定] を書く" --> GC
  FF -- "メニューを読む・実績と拠点を書く" --> GS
  GPT -- "実績を読む・Schedule_Plan と AI_Review を書く・メニュー変更を提案" --> GS
```

## 2. 構成要素

| 要素 | 実体 | 役割 |
|---|---|---|
| Five Fronts | claude.ai Artifact（`app/five-fronts/index.html` ＋ `core.js` ＋ 非公開の `config.json`） | 予定タブ: 「寝る」で拠点と起床予定を受け取り、習慣（運動・英語）と前線の枠をその日の空き時間に置いて `[確定]` として登録。今週の拠点の指定。記録タブ: ワンタップの実績記録とダッシュボード。設定タブ: 前線・本人の前提・所要時間・標準重量・スプレッドシートの作成 |
| 週次スケジュール暫定 | Claude のクラウド定期タスク（日曜 19:49 JST） | 来週の `[暫定]` 枠を作る（プロンプトは `reference/scheduler/routines/weekly-draft.prompt.md`） |
| Google Calendar | 本人のメインカレンダー | 予定の唯一の置き場所 |
| Google Sheets「VIVANT LOG」 | 本人の Google Drive | メニュー、目標、実績、拠点、所要時間、ChatGPT の提案。Claude と ChatGPT の共通の文脈 |
| Artifact DB | claude.ai（本人だけが読み書き） | 前線（`projects`）、本人の前提、直近の確定、就寝記録、スプレッドシート ID のキャッシュ |
| ChatGPT | ChatGPT の Google Drive 連携 | 実績の分析、`Schedule_Plan`（日ごとの量・休み・短縮）と `AI_Review` の記入、メニュー変更の提案（`docs/AI_MANAGEMENT.md`） |
| `gas/`（旧 VIVANT） | Google Apps Script | 統合前の記録アプリ。**未デプロイのまま凍結**。同じシート構成なので、必要なら同じスプレッドシートに紐づけて使える |

## 3. 書き手の分担

| データ | 書く | 読む |
|---|---|---|
| Google Calendar の `[暫定]` | 週次の定期タスク | Five Fronts、本人 |
| Google Calendar の `[確定]` | Five Fronts の「寝る」 | 本人 |
| `Daily_Log` `Days` `Expenses` | Five Fronts の記録タブ | ChatGPT、Five Fronts |
| `Plan_Days` | Five Fronts（「寝る」・今週の拠点） | Five Fronts、週次の定期タスク（予定）、ChatGPT |
| `Schedule_Plan` `AI_Review` | ChatGPT（本人の確認つき） | Five Fronts |
| `Training_Menu` `Schedule_Blocks` `Schedule_Durations` `Venues` `Goals` | 本人（ChatGPT の提案を本人が反映）。`Goals` と `Schedule_Durations` は設定タブからも | Five Fronts、ChatGPT |
| `Assessments` | 本人・ChatGPT | ChatGPT |

自動処理が予定を作成・削除してよいのは、説明欄に `LifeManager自動配置` がある予定だけ。本人の予定は読むだけ。

## 4. 認証と接続

- Five Fronts は Artifact の `mcp` 機能で、閲覧者本人の claude.ai コネクタを呼ぶ。使うツールは宣言したものだけ: Google Calendar（`list_events` `create_event` `delete_event`）、Google Drive（`search_files` `create_file`）、Google Sheets（`get_values` `update_values` `append_values` `update_spreadsheet` `get_spreadsheet`）。トークンはページに渡らない。初回に本人が許可する。
- スプレッドシートは Drive で名前（`VIVANT LOG`）から探す。見つけた ID は Artifact DB の `settings/sheet` にだけ置く（コードとこのリポジトリには書かない）。同名が複数あれば止める。
- 週次の定期タスクは、タスクに付けた Google Calendar・Google Sheets・Google Drive のコネクタで動く。
- LLM（配分の案）は Artifact の `sample`（本人の Claude 利用枠）。使えなければ決定的な配分で続ける。

## 5. 公開リポジトリと本番の分け方

- リポジトリには個人情報を含まないコードだけを置く。案件名・カレンダーの色・別名は Artifact DB の前線に、店舗名とアプリの URL は `app/five-fronts/config.json`（Git 管理外、Artifact にだけ公開）に置く。ひな形は `config.example.json`。
- 本番への反映は、`app/five-fronts/` の `index.html` `core.js` `config.json` を Artifact に公開する（`publish_files`）。手順は README。
- `reference/scheduler/` は統合前（2026-12-07 版）の写し。比較用で、本番では使わない。

## 6. 移行

- Five Fronts の DB はそのまま使う。英語・運動の前線は `kind: "habit"` に切り替え、配分は VIVANT LOG の定義に従う。
- VIVANT（GAS）は未デプロイで実データがなかったため、データ移行は不要。Five Fronts の設定タブからスプレッドシートを新しく作った（2026-12-08）。
- 旧 VIVANT の `index.html`（ブラウザ保存版）にデータがある場合は、その画面の JSON 出力を使って手で `Daily_Log` に移す（未対応）。
