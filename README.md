# アイコンめくり

月のテーマと元アイコンから日替わりのイラストを作り、カレンダーで確認・承認してSlackのプロフィールに反映するデスクトップアプリです。[要件定義書](REQUIREMENTS.md)と[初期版の進捗](https://github.com/ryo0809/icon-mekuri-app/issues/18)を参照してください。

Googleでログインすると、本人の当月カレンダーが開きます。端末上のPNG・JPEGを選んで元画像をプレビューできます。

## 初回セットアップ

Node.js 24.15以降の24系と同梱のnpmを使用します。初回の依存関係とElectronランタイムの取得にはネットワーク接続が必要です。リポジトリ直下で実行してください。

```sh
npm ci
```

## デスクトップを起動する

初回は[Googleログインの設定](docs/google-login.md)を行い、下記の「ローカルWorkerを起動する」の手順でマイグレーションを適用してWorkerを起動してください。別のターミナルからデスクトップを起動します。

```sh
npm run dev
```

ViteでReact画面を、TypeScriptでElectronのメインプロセスをビルドしてから起動します。「Googleでログイン」を押し、ブラウザでアカウントを選んでアプリに戻ります。カレンダーの下で元画像をプレビューできます。コードを変更したらウィンドウを閉じ、同じコマンドを再実行してください。ビルド済みのアプリだけを起動するコマンドは `npm run start:desktop` です。

開発ツール内から起動してElectronがNode.jsとして動作する場合は、起動元のシェルで `ELECTRON_RUN_AS_NODE` を解除してください。PowerShellでは `$env:ELECTRON_RUN_AS_NODE = $null` を実行します。

## ローカルWorkerを起動する

別のターミナルで次を実行します。

```sh
npm run db:migrate:local -w @icon-mekuri/worker
npm run dev:worker
```

ブラウザで `http://127.0.0.1:8787/health` を開き、`{"status":"ok"}` が返ることを確認してください。終了はCtrl+Cです。デスクトップとWorkerは個別に起動・検証できます。

## ビルドと検証

```sh
npm run typecheck
npm run build
npm run smoke -w @icon-mekuri/desktop
npm run smoke -w @icon-mekuri/worker
npm run smoke:auth -w @icon-mekuri/worker
```

ビルド先は `apps/desktop/dist` と `apps/worker/dist` です。WorkerのビルドはWranglerのdry runです。スモークテストはGUIを利用できる環境で実行し、ビルド済みのElectronでPNGの表示とセキュリティ設定を確認します。GitHub ActionsでもWindows上で認証・アカウント切替・画像表示・Workerの所有者確認を検証します。

## 画像生成の検証結果

[Workers AIで31日分を生成した評価](docs/evaluations/workers-ai/README.md)に、無料枠の実測、36pxでの比較画像、手元で同じ条件を試す手順をまとめています。

## 無料構成と設定

[Cloudflareの開発・手動配備ガイド](docs/cloudflare.md)に、D1・KV・Queues・SQLite版Durable Objects・AIのバインディング、無料枠、必要な設定名をまとめています。ローカルでAIとSlackの動作を試すには `npm run smoke -w @icon-mekuri/worker` を実行してください。実際のプロフィールやAI利用枠には影響しません。
