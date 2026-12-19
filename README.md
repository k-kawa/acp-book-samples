# acp-book-samples

『ACP で自作アプリにコーディングエージェントを組み込む本 TypeScript で Claude Code・Codex・Antigravity CLI を動かす Agent Client Protocol 入門』（川崎 孝平）のサンプルのコードです。TypeScript で書いてあり、Node.js で動きます。

本に載せているコードは、このリポジトリから抜粋しています。

## 用意するもの

- Node.js 22 以上
- Claude Code へのログイン（ターミナルで `claude` を起動し、`/login` でログインします）
- 第7章の PDF レビューツールを動かすときは、Typst の `typst` コマンド

サンプルは、何も指定しなければ Claude Code を ACP でつなぐ公式のアダプタ（`@agentclientprotocol/claude-agent-acp`）を起動します。アダプタは `npm ci` で一緒に入り、Claude Code と同じログインの状態を使います。

## 動かし方

```text
git clone https://github.com/k-kawa/acp-book-samples.git
cd acp-book-samples
npm ci
npx tsx src/minimal-client.ts "このディレクトリにあるファイルを教えて"
```

`npm install` ではなく `npm ci` を使うと、`package-lock.json` に書かれたとおりのバージョンが入り、本で確かめたバージョンと揃います。

サンプルは本物のエージェントにプロンプトを送ります。使っているプランの利用枠を消費し、プロンプトの内容によっては手元のファイルが書き換えられます。消えて困るものがないディレクトリで試してください。

## 章とファイルの対応

| 章 | ファイル | 何をするか |
| --- | --- | --- |
| 第3章 | `src/raw-client.ts` | SDK を使わずに、JSON を 1 行ずつ書いて読む |
| 第3章 | `src/acp-spy.ts` | あいだに挟まって、行き来する JSON を記録する |
| 第4章 | `src/minimal-client.ts` | SDK で作る最小のクライアント |
| 第4章 | `src/cancel-client.ts` | ターンをキャンセルし、`stopReason` で次の動きを決める |
| 第4章〜第7章 | `src/agent.ts` | エージェントを起動する処理をまとめたもの |
| 第5章 | `src/fs-client.ts`、`src/workspace.ts` | 許可の確認に答え、ファイルの読み書きを受ける |
| 第6章 | `src/load-session.ts` | 前のセッションを再開する |
| 第6章 | `src/restore-session.ts` | `session/load` を使えないエージェントで、残した記録から続きを始める |
| 第6章 | `src/prompt-queue.ts` | 同じセッションへのプロンプトを 1 つずつ送る |
| 第7章 | `pdf-review/` | PDF レビューツール |

PDF レビューツールは次のように起動し、ブラウザで http://localhost:4600 を開きます。起動する前に `npx tsx pdf-review/doctor.ts` を流すと、要るものが揃っているかを確かめられます。

```text
npx tsx pdf-review/server.ts
```

## ほかのエージェントで動かす

第4章の `cancel-client.ts` と、第5章から第7章のサンプルは、起動するコマンドを環境変数 `ACP_AGENT` で変えられます。

```text
ACP_AGENT="agy acp" npx tsx src/fs-client.ts "README.md を要約して"
```

本文と記録は Claude のアダプタで確かめたもので、ほかのエージェントでの動きまでは確かめていません。

## 確かめたバージョン

- ACP の仕様 v1（`protocolVersion: 1`）
- `@agentclientprotocol/sdk` 2.15.0
- `@agentclientprotocol/claude-agent-acp` 0.118.0

2026 年 12 月の時点で確かめています。

## 誤りの報告

このリポジトリの Issue で、本とサンプルの誤りの報告を受け付けています。いただいた報告は確かめたうえで、正誤表で答えます。正誤表は https://www.kkawai.net/books/acp/ に置きます。

使い方の質問や、ご自分のコードについての相談には、個別にお答えしていません。あらかじめご了承ください。

## ライセンス

コードは MIT ライセンスで公開しています。ご自分のアプリにコピーして使っていただけます。条件は [LICENSE](LICENSE) をご覧ください。
