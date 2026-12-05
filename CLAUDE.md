# アイコンめくりの開発ガイド

作業開始時に [REQUIREMENTS.md](REQUIREMENTS.md) と対象Issueの受け入れ条件を読む。アプリはユーザーごとのカレンダーを扱い、Cloudflareの無料枠で動かす。起動コマンドと設定名は [README.md](README.md) が基準。

## クリーンアーキテクチャ

依存は外側から内側に向ける。デスクトップのローカルプレビューが最初の実装例。

| 場所 | 責務 |
|---|---|
| `apps/desktop/src/domain` | フレームワークに依存しない規則。画像形式はバイト列で識別する。 |
| `apps/desktop/src/application` | ユースケースと、それが必要とする操作の型。プレビューは `PreviewSource` を介して検査済みの形式で画像を開く。 |
| `apps/desktop/src/adapters` | ユースケースが定義した型をブラウザのFile、Image、Blob URLで実装する。 |
| `apps/desktop/src/ui` | Reactで操作・結果・エラーを表示し、ユーザー操作を注入されたユースケースに渡す。 |
| `apps/desktop/src/main.tsx` | アダプターとユースケースを組み立てて画面に渡す。 |
| `apps/desktop/electron` | ウィンドウ、システムブラウザ、ループバック受信、セッションと用途別IPCを扱う。 |
| `apps/worker/src/index.ts` | HTTPからの入口。セッションと所有者を検証し、ログインのユースケースにD1・Googleアダプターを渡す。 |

ドメインとアプリケーション層はNode.js、DOM、Electron、React、CloudflareのAPIから独立させる。`tsconfig.core.json` はこの2層を標準のECMAScript型だけで検査する。将来の承認・予約ルールは内側に置き、D1・KV・Slack・Workers AIはユースケースが必要とするポートの外部実装としてWorkerの入口で組み合わせる。実際に使う機能に合わせてポートを定義する。

## Electronと個人データ

レンダラーはサンドボックスとコンテキスト分離を有効にし、Node連携を無効にする。現段階のファイル操作は利用者が選んだファイルのプレビューだけで、ブラウザ標準のファイル選択で足りる。認証IPCは用途ごとに公開し、メイン側で送信元ウィンドウ・メインフレーム・URLを検証する。

画像を切り替えたり画面を閉じたりした際にBlob URLを解放する。Electronのメインモジュールでは `app.whenReady()` をトップレベルawaitで待つと初期化が停止するため、準備完了後の処理をコールバックに登録する。Slack・Googleの秘密値と個人トークンはWorker側で扱う。

個人データのAPIは `/api/users/:userId/` に追加し、認証済みの所有者IDで各レコードの読み書きも絞り込む。KV画像を公開するときも、先にD1で所有者を検証する。アカウントの切替時には画面配下の元画像とBlob URLを破棄する。認証の変更はビルド後に `npm run smoke:auth -w @icon-mekuri/worker` とElectronのスモークテストで検証する。

## Wranglerの依存更新

Wranglerをルートの開発依存として管理し、Miniflareが固定するwsの修正版をルートのoverridesで指定する（GHSA-37g9-w4hg-h9qr）。Wrangler更新時は上流の固定バージョンを確認し、修正版に移行済みならoverrideを外して `npm ci`、`npm ls ws`、`npm audit`、ローカルWorkerの起動を確認する。

ローカルの模擬生成は `LOCAL_AI`、実AIによるローカルレビューは `CLOUD_IMAGE_EDITOR`、配備用は `AI` を使う。キューに入れる際に実AIの選択をジョブに保存し、再配送時もその指定を使う。カレンダーの結合テストでは `SIMULATE_AI_QUOTA=true` で本番相当の上限と再開を検証する。

## Workers AIの実測

実APIを使う検証は [評価手順](docs/evaluations/workers-ai/README.md) に従い、通常の起動やCIとは独立して実行する。Analyticsには集計遅延がある。件数が揃うまでは計測コマンドだけを再実行し、日次枠の判定には未計上の生成分も考慮する。

## 変更後の確認

1. ルートで `npm run typecheck` と `npm run build` を実行する。
2. デスクトップを変更した場合は `npm run smoke -w @icon-mekuri/desktop` でビルド済みの画面を確認する。
3. Workerを変更した場合は `npm run smoke -w @icon-mekuri/worker` で隔離したローカル環境のD1・KV・Queues・SQLite・AIおよびSlackのモックを確認する。配備用設定とモックの境界は [Cloudflareの開発・手動配備ガイド](docs/cloudflare.md) を参照する。その後、 `npm run dev:worker` で起動し、該当するHTTP応答を確認する。開発基盤の確認は `GET /health` で行う。
4. 依存関係の向き、検証方法、運用上の前提が変わったら、同じ変更でこのガイドとREADMEの該当箇所を更新する。

## カレンダーと予約の変更

日付・照合・タイムゾーンの規則は Worker の `application`、画像とSlackへのI/Oは `adapters` に置く。カレンダーの正本はD1。キューメッセージにはジョブIDのみを入れ、対象日・版・所有者はDBから取得する。旧版の画像、指紋、Slack送信結果を、候補の取消や月変更に伴って削除しない。Slackのアラームは本人の承認済み版を直前に照合する。

配布の受け入れ試験はREADMEの `package:win` と `test:package` を順に実行する。試験は一時Worker・隔離したElectronプロファイルを使う。対象OSはWindows x64。
