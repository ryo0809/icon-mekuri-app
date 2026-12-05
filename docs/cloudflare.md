# Cloudflare無料環境の起動と手動配備

## ローカル開発

`npm ci` を実行したリポジトリ直下で次を実行する。CloudflareやSlackの認証情報は不要。

```sh
npm run db:migrate:local -w @icon-mekuri/worker
npm run dev:worker
```

`GET http://127.0.0.1:8787/health` は `{"status":"ok"}` を返す。D1とKVのローカルデータはWorkerの `.wrangler/state` に保存される。D1の適用済みファイルは次回のマイグレーション時にスキップされる。

`npm run smoke -w @icon-mekuri/worker` は、別の一時ランタイムで同じ設定を起動する。D1の書き込みと再適用、512px画像の生成とKV保存、Slackへのmultipart送信、Queueへの投入、Durable ObjectのSQLiteクエリを確認する。

| バインディング | ローカル | 配備先 |
|---|---|---|
| DB | ローカルD1、最初のテーブルは app_users | Cloudflare D1 |
| ICON_IMAGES | ローカルKV | Workers KV。アクセスはWorker経由 |
| GENERATION_QUEUE | ローカルの送信元とコンシューマー | Cloudflare Queuesで日別ジョブを処理 |
| SLACK_SCHEDULES | SlackScheduleクラスのSQLiteストレージ | SQLite版Durable Objects。ユーザー別アラームで次の切替を予約 |
| AI | LOCAL_AIが元画像から試験用PNGを生成する。通常のローカル起動ではNeuronsを予約しない | Workers AIのネイティブバインディング |
| SLACK_API | サービスバインディング経由でテスト用users.setPhotoを呼ぶ | 本人のOAuth認可でSlack Web APIを呼ぶ |

通常の開発は `wrangler.jsonc` と `wrangler.mocks.jsonc` を一緒に起動する。実AIの消費やSlackプロフィールの変更は発生しない。アプリから実AIを使うレビューでは `npm run dev:worker:ai` を実行し、設定で「Workers AIで描き直す」を選ぶ。アカウント全体の利用量を計測する場合は[実測手順](evaluations/workers-ai/README.md)を使う。

## 手動配備

以下はCloudflareへ公開する担当者の操作。**Workers Free** の対象アカウントを選ぶ。実リソースを作成する操作はローカル開発とCIから独立している。

1. リポジトリ直下で `npm ci` を実行し、`apps/worker` に移動する。以降のコマンドはこのディレクトリで実行する。初回は `npx wrangler login`、続けて `npx wrangler whoami` で対象アカウントを確認する。複数アカウントを利用する場合は `CLOUDFLARE_ACCOUNT_ID` で一つを指定する。
2. `wrangler.production.example.jsonc` を隣の `wrangler.production.jsonc` にコピーする。後者はGitの管理対象外。
3. 初回のみ以下でD1・KV・Queueを作成する。既存環境では対応するリソースを再利用する。

```sh
npx wrangler d1 create icon-mekuri --no-update-config
npx wrangler kv namespace create icon-mekuri-images --no-update-config
npx wrangler queues create icon-mekuri-generation
```

4. 作成時に表示されたD1のUUIDを `REPLACE_WITH_D1_DATABASE_ID` に、KVのIDを `REPLACE_WITH_KV_NAMESPACE_ID` に記入する。WorkerのビルドとD1の変更内容を確認し、適用してから公開する。

```sh
npx wrangler deploy --dry-run --config wrangler.production.jsonc
npx wrangler d1 migrations list DB --remote --config wrangler.production.jsonc
npx wrangler d1 migrations apply DB --remote --config wrangler.production.jsonc
npx wrangler deploy --config wrangler.production.jsonc
```

5. 配備時に表示されるWorkerのURLの `/health` を開き、200と `{"status":"ok"}` を確認する。SQLite版Durable Objectsのクラスは初回デプロイ時の `new_sqlite_classes` で登録される。Googleログインを有効にするには[認証の設定手順](google-login.md)に従う。

## 秘密値の置き場所

上記のヘルスチェックとローカルテストには秘密値の登録は不要。GoogleログインとSlack連携には、次の名前でWorker側に設定する。

| 用途 | 設定名 |
|---|---|
| Google OAuth | GOOGLE_CLIENT_ID、GOOGLE_CLIENT_SECRET |
| Slack OAuth | SLACK_CLIENT_ID、SLACK_CLIENT_SECRET、SLACK_REDIRECT_URI（HTTPSの /slack/callback）、SLACK_TOKEN_KEY（32バイト乱数のBase64） |

ローカルでは `apps/worker/.dev.vars`、公開先ではたとえば `npx wrangler secret put SLACK_CLIENT_SECRET --config wrangler.production.jsonc` の対話入力を使う。ElectronとViteの環境変数に秘密値を入れない。Wranglerの操作用トークンを使う場合、`CLOUDFLARE_API_TOKEN` は配備プロセスにだけ渡す。Workers AIの本番呼び出しはAIバインディングを使う。

## 無料枠の制約

- Workers AIはアカウント全体で1日10,000 Neurons。上限時は生成を保留し、翌日の枠で再開する方針。ローカルでは `dev:worker:ai` で画像編集用のリモートバインディングを有効にし、設定で実AIを選択した新しい生成にだけ利用する。[公式料金](https://developers.cloudflare.com/workers-ai/platform/pricing/)
- KVの無料ストレージはアカウント全体で1 GB。D1には保存容量・行の読み書きの上限がある。[KV料金](https://developers.cloudflare.com/kv/platform/pricing/)・[D1料金](https://developers.cloudflare.com/d1/platform/pricing/)
- Queuesの無料枠は1日10,000操作で、メッセージ保持は24時間。生成処理では未完了日の状態をD1に保存する。[Queues料金](https://developers.cloudflare.com/queues/platform/pricing/)・[保持期間](https://developers.cloudflare.com/queues/platform/limits/)
- Durable ObjectsはSQLite版を使う。無料枠を使い切ると該当操作はエラーになる。今回の構成にはプラン変更、有料ストレージへの切替、CIからの自動配備は含まれない。課金はアカウントの契約に従うため、既に有料のアカウントでは配備前にプランを確認する。[Durable Objects料金](https://developers.cloudflare.com/durable-objects/platform/pricing/)
