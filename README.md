# アイコンめくり

月のテーマと元アイコンから日替わりのイラストを作り、カレンダーで確認・承認してSlackのプロフィールに反映するデスクトップアプリです。[要件定義書](REQUIREMENTS.md)と[初期版の進捗](https://github.com/ryo0809/icon-mekuri-app/issues/18)を参照してください。

この開発基盤では、端末上のPNG・JPEGを選んでプレビューし、別プロセスのローカルWorkerで疎通を確認できます。画像プレビューは端末内で完結します。

## 初回セットアップ

Node.js 24.15以降の24系と同梱のnpmを使用します。初回の依存関係とElectronランタイムの取得にはネットワーク接続が必要です。リポジトリ直下で実行してください。

```sh
npm ci
```

## デスクトップを起動する

```sh
npm run dev
```

ViteでReact画面を、TypeScriptでElectronのメインプロセスをビルドしてから起動します。ファイル選択からPNGまたはJPEGを開くとプレビューが表示されます。コードを変更したらウィンドウを閉じ、同じコマンドを再実行してください。ビルド済みのアプリだけを起動するコマンドは `npm run start:desktop` です。

開発ツール内から起動してElectronがNode.jsとして動作する場合は、起動元のシェルで `ELECTRON_RUN_AS_NODE` を解除してください。PowerShellでは `$env:ELECTRON_RUN_AS_NODE = $null` を実行します。

## ローカルWorkerを起動する

別のターミナルで次を実行します。

```sh
npm run dev:worker
```

ブラウザで `http://127.0.0.1:8787/health` を開き、`{"status":"ok"}` が返ることを確認してください。終了はCtrl+Cです。デスクトップとWorkerは個別に起動・検証できます。

## ビルドと検証

```sh
npm run typecheck
npm run build
npm run smoke -w @icon-mekuri/desktop
```

ビルド先は `apps/desktop/dist` と `apps/worker/dist` です。WorkerのビルドはWranglerのdry runです。スモークテストはGUIを利用できる環境で実行し、ビルド済みのElectronでPNGの表示とセキュリティ設定を確認します。GitHub ActionsでもWindows上でこの3コマンドを実行します。

## 画像生成の検証結果

[Workers AIで31日分を生成した評価](docs/evaluations/workers-ai/README.md)に、無料枠の実測、36pxでの比較画像、手元で同じ条件を試す手順をまとめています。

## 無料構成と設定

この段階のローカル起動に認証情報は不要です。開発時のWorker名、エントリーポイント、互換日は `apps/worker/wrangler.jsonc` の `name`、`main`、`compatibility_date` で指定しています。

以下は[クラウド設定のIssue](https://github.com/ryo0809/icon-mekuri-app/issues/3)以降で使う予定の名前です。

| 用途 | 設定名・バインディング名の案 |
|---|---|
| Workers AIのFLUX.2 [klein] 4B | `AI` |
| D1のユーザー・予約・承認、KVの非公開画像 | `DB`、`ICON_IMAGES` |
| 日別生成のQueues、SQLite版Durable ObjectsのSlack予約 | `GENERATION_QUEUE`、`SLACK_SCHEDULES` |
| GoogleログインのWorker側設定 | `GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET` |
| Slack本人認可のWorker側設定 | `SLACK_CLIENT_ID`、`SLACK_CLIENT_SECRET` |

無料枠の上限に達した場合は生成を保留し、枠の回復後に再開する設計です。ローカルの秘密値は `apps/worker/.dev.vars`、配備時はWorkersのSecretsで管理します。実装上の境界と作業手順は [CLAUDE.md](CLAUDE.md) にまとめています。
