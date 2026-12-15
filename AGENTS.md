# AGENTS.md — AI 開発エージェント向けのルール

Claude と ChatGPT（Codex など）の両方がこのリポジトリで作業する。作業の前に `PROJECT_CONTEXT.md` と `docs/ARCHITECTURE.md` を読むこと。

## 1. 絶対に守ること

- **公開リポジトリ。** 認証情報、API キー、トークン、メールアドレス、カレンダー ID、スプレッドシート ID、実際の予定、個人の実績データ、本人の前提（`settings/profile`）、案件名・所属組織名、店舗名をコミットしない。個人の値は `app/five-fronts/config.json`（Git 管理外）か Five Fronts の Artifact DB、またはスプレッドシートに置く。
- **従量課金の API を使わない。** OpenAI API・Claude API をアプリから呼ばない。LLM は claude.ai のサブスクリプション内（Artifact の `sample`、定期タスク）と ChatGPT の Google Drive 連携だけ。
- **既存の運用を壊さない。** 本番は claude.ai の Artifact と、毎週日曜のクラウド定期タスク。挙動を変えるときは、何が変わるかを本人に説明してから反映する。
- **過去データを変えない。** `Daily_Log` の既存行を並べ替え・削除しない。目標を変えても過去の行の `target_json` は書き換えない。今日より前の `Schedule_Plan` を変えない。
- **本人の予定を変えない。** 自動処理が作成・削除してよいのは、説明欄に `LifeManager自動配置` がある予定だけ。
- **配分の仕組みを二重に作らない。** 空き時間の計算と前線の配分は `app/five-fronts/index.html`、習慣の配置は `app/five-fronts/core.js` の `placeHabits`。別のスケジューリングエンジンを作らない。

## 2. ファイルの役割

| パス | 役割 |
|---|---|
| `app/five-fronts/index.html` | Five Fronts 本体（claude.ai Artifact）。画面、カレンダー・スプレッドシートの読み書き、前線の配分 |
| `app/five-fronts/core.js` | 実行環境に依存しない純粋関数（習慣の配置、集計、シートの初期値）。ブラウザ・Node・GAS で動く |
| `app/five-fronts/core.test.js` | `node --test app/five-fronts/core.test.js` |
| `app/five-fronts/config.example.json` | 非公開の設定 `config.json` のひな形 |
| `docs/` | 設計文書。仕様を変えたら同じ変更で更新する |
| `reference/scheduler/` | 統合前（2026-12-07 版）の写し。比較用。直さない |
| `gas/` `index.html` | 旧 VIVANT（GAS 版・ブラウザ保存版）。凍結。本人の指示なしに変えない |

## 3. 変更の手順

1. 変更の目的と影響範囲（カレンダー・スプレッドシート・DB のどれに触るか）を確認する。
2. 純粋関数で表せるものは `core.js` に書き、`core.test.js` にテストを足す。
3. `index.html` の変更は、スクリプトの構文チェック（`node --check`）を通す。
4. `docs/` を同じ変更で更新する。進捗は `docs/ROADMAP.md`。
5. 専用ブランチで作業し、Pull Request を出す。本番（Artifact）への公開は本人の確認後。

## 4. 本番への公開（Claude Code から）

- Artifact に `app/five-fronts/index.html` `core.js` `config.json` を `publish_files` で公開する。コネクタのツールを増やすときは、先に `declare_capabilities` で宣言してから公開する。
- 公開した版で、本人に「寝る」と記録タブを一度動かしてもらい、カレンダーとスプレッドシートを読み取りで確認する。

## 5. スプレッドシートを触るとき

- シートごとに書き手は 1 つ（`docs/ARCHITECTURE.md` 3 章）。
- 値は文字列で返る。日付の列は書式なしテキスト。日付を書くときは `YYYY-MM-DD` の文字列。
- 列を足すときは末尾に足し、`core.js` の `HEADERS` と `docs/DATA_MODEL.md` を同時に直す。既存シートの列の順番は変えない（旧 VIVANT と互換）。
