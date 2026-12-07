# VIVANT LOG

個人用の身体・英語トレーニング管理。予定通りなら達成ボタンのみ、差分がある場合だけ実績を入力する。

## 本番構成（GAS + Google Sheets）

- `gas/Code.gs`: バックエンド、初期化、日別実績・目標管理
- `gas/Index.html`: GAS HTML Service向けUI
- `index.html`: 旧ローカル保存版（別系統、データは自動移行されない）

OpenAI API、Supabase、外部ホスティングは不要。ChatGPTは接続済みGoogle Driveからシートを参照する。

## 初回デプロイ

1. https://sheets.new から新しいスプレッドシートを作成し、`VIVANT LOG` と命名する。
2. 拡張機能 → Apps Script を開く。
3. 既存の `コード.gs` の内容を `gas/Code.gs` で置き換える。
4. ファイル追加 → HTML を選択し、名前を `Index` にして `gas/Index.html` を貼る。
5. 保存し、関数選択から `setup` を実行してGoogleの権限を承認する。6シートが生成されることを確認する。
6. デプロイ → 新しいデプロイ → ウェブアプリ。実行ユーザーは自分、アクセスできるユーザーは自分のみ。匿名や全員には公開しない。
7. 発行された `/exec` URLを開き、動作確認する。iPhoneのSafariで共有 → ホーム画面に追加。
8. 更新時はデプロイを管理 → 編集 → 新バージョン → デプロイ。

## 運用

Training_Menu の weekday は日曜0〜土曜6、毎日は-1。category は english / gym。target_json は数値目標のJSON。重量未設定は null。Goals の weight_kg に標準重量を登録する。実績保存済みの日の目標は固定される。Daily_Log の既存行を並べ替えたり削除したりしない。分析は別タブで行う。

日次：パス単準1級100語、リスニング11問＋復習、シャドーイング10分、英会話15分。月・水・金は筋力、火・木40分および土60分の有酸素、日20分の軽いウォーキング。上野・本郷・秋葉原・岡崎を想定。重量は初回設定、体力に応じて調整。

## 記録ルール

pending=未記録、done=達成、modified=実績変更、missed=未実施。rest=trueの場合は運動を達成率の分母から除外する。未記録日を分析から無条件に除外しない。実績JSONと目標JSONを比較する。AI_Review と Assessments は現時点でシート直接入力用。

## 検証・制約

GAS実環境へのデプロイ、権限付与、iPhone実機テストは未実施。Daily_LogとDaysの書き込みは別操作なので、途中障害時の完全なトランザクション保証はない。公開GitHubには個人記録・シートID・認証情報を保存しない。Webアプリは必ず本人限定で公開する。
