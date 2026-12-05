# Googleログインの設定

## ローカルで試す

1. Google CloudのGoogle Auth Platformでアプリ名、対象ユーザー、連絡先を設定する。外部向けでテスト公開中の場合は、ログインに使うGoogleアカウントをテストユーザーに追加する。
2. OAuthクライアントを **デスクトップ アプリ** として作成する。発行された値を `apps/worker/.dev.vars` に保存する。このファイルはGitの管理対象外。

   ```dotenv
   GOOGLE_CLIENT_ID=取得したクライアントID
   GOOGLE_CLIENT_SECRET=取得したクライアントシークレット
   ```

3. リポジトリ直下のターミナルでローカルD1を準備し、Workerを起動する。

   ```sh
   npm run db:migrate:local -w @icon-mekuri/worker
   npm run dev:worker
   ```

4. 別のターミナルで `npm run dev` を実行する。「Googleでログイン」で既定ブラウザを開き、認証後はアプリが自動で手前に戻る。完了タブは自動で閉じるよう要求する。ブラウザ側で自動終了が制限される場合は、タブを手動で閉じられる。当月のカレンダーが表示される。「設定」で元画像を選ぶ。Slackの接続は後から行える。
5. 元画像を選んでログアウトし、別のアカウントでログインする。前の画像が表示されないことを確認する。キャンセルはアプリまたはGoogleの同意画面から行える。ブラウザのタブだけを閉じた場合は、アプリ側の「キャンセル」で再開できる。

## 配備先のWorkerを使う

[Cloudflareの手動配備](cloudflare.md)の手順に沿ってD1にマイグレーションを適用する。`apps/worker` で次のコマンドを実行し、値は対話入力する。

```sh
npx wrangler secret put GOOGLE_CLIENT_ID --config wrangler.production.jsonc
npx wrangler secret put GOOGLE_CLIENT_SECRET --config wrangler.production.jsonc
```

デスクトップを起動する端末で `ICON_MEKURI_API_URL` に配備先WorkerのHTTPSオリジンを指定する。ローカルの既定値は `http://127.0.0.1:8787`。

## セッションと保存データ

Electronは一時ポートで `127.0.0.1` を待ち受け、システムブラウザを使ってPKCE付きの認可コードを受け取る。Workerは5分間有効な認証要求を一度だけ消費し、Googleの署名・発行者・対象クライアント・有効期限・nonceを検証する。利用者はGoogleの `sub` で識別し、要求スコープは `openid` のみ。[GoogleのデスクトップOAuthガイド](https://developers.google.com/identity/protocols/oauth2/native-app)・[OpenID Connectガイド](https://developers.google.com/identity/openid-connect/openid-connect)

アプリのセッションは24時間有効。D1にはトークンのハッシュと所有者を保存し、デスクトップはトークンをメインプロセスのメモリーに保持する。アプリを再起動するとログイン画面が開く。ログアウトするとWorker上のセッションも失効する。通信障害でログアウトを完了できなかった場合は個人画面を閉じ、再試行ボタンを表示する。
