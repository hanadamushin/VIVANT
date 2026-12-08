# reference/scheduler — 既存スケジュール管理アプリ（Five Fronts）の参照コード

VIVANT と連携させる既存アプリの、実際に動いている実装の写し。ここのファイルは **参照用** で、VIVANT の本番（`gas/`）からは読み込まれない。設計の説明は `docs/` を参照。**統合前（2026-12-07 版）の写しで、現在の本番は `app/five-fronts/`。**

| ファイル | 内容 | 本番との関係 |
|---|---|---|
| `five-fronts/index.html` | Five Fronts 本体（claude.ai Artifact、1ファイル） | 2026-12-08 時点の公開版と同じ処理。公開用に、氏名を「本人」、案件・所属の名前と前線 id を一般名（プロジェクトA／B、本業、研究）に置き換えた |
| `five-fronts/planner-core.js` | 空き時間検出・週の残り計算・案の検証・fallback 配分などを実行環境から切り離した版 | `index.html` の同名処理と同じアルゴリズム。GAS / Node / ブラウザで読める |
| `five-fronts/planner-core.test.js` | 架空データでの動作確認 | `TZ=Asia/Tokyo node reference/scheduler/five-fronts/planner-core.test.js` |
| `routines/weekly-draft.prompt.md` | 日曜夜に来週の[暫定]枠を作るクラウド定期タスクのプロンプト | 個人情報を `<...>` に置換したテンプレート |
| `routines/daily-confirm-morning.retired.md` | 毎朝その日の枠を確定していた定期タスクのプロンプト | **停止中**（2026-12-07）。役割は「寝る」に移った。記録として残す |
| `data/projects.example.json` | Artifact DB のドキュメント構造の例 | 構造は本番と同じ。値は簡略化 |

## 公開しないもの

- 本人の予定、カレンダー ID / メールアドレス、Artifact DB の `settings/profile`（生活の前提の自由記述）、`sleep/*` の記録
- 定期タスクの ID、Artifact の URL、コネクタの認証情報
- 参加している案件・所属組織の名前と日程（公開用に一般名へ置き換えている。本番の前線 id とは異なる）

## index.html を単体で動かすには

claude.ai の Artifact として公開したときだけ動く（`window.claude.use("db" | "mcp" | "sample")` を使う）。ブラウザで直接開くと「claude.ai で開くと使えます」と表示されて止まる。
