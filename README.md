# acp-book-samples

『Agent Client Protocol 入門』のサンプルのコードです（TypeScript、Node.js）。

| 場所 | 中身 |
| --- | --- |
| `src/` | 章ごとの小さなクライアント（第3章〜第6章） |
| `pdf-review/` | 第7章の PDF レビューツール |

## 必要なもの

| もの | 使うところ | 入れ方 |
| --- | --- | --- |
| Node.js 22 以上（npm、npx を含む） | すべて | https://nodejs.org/ |
| Claude Code へのログイン | すべて（決まりのエージェントの Claude のアダプタが使う） | `claude` を起動してログイン。ほかのエージェントを使うときは、環境変数 `ACP_AGENT` に起動するコマンドを入れる（例：`ACP_AGENT="gemini --acp"`） |
| [Typst](https://github.com/typst/typst) | `pdf-review/`（原稿を PDF に組む） | `brew install typst` など |
| フォント Hiragino Mincho ProN | `pdf-review/`（原稿の `main.typ` が使う） | macOS には入っている。ほかの OS では、`main.typ` の `font` を手元にあるフォントに変える |
| ポート 4600 が空いていること | `pdf-review/`（http://localhost:4600） | 使われているときは `PORT=4601` のように変える |

npm の依存（ACP の SDK、Claude のアダプタ、pdf.js、tsx、TypeScript）は、`npm ci` で入ります。

## 動かし方

```
npm ci
npx tsc --noEmit                # 型の確かめ
npx tsx src/minimal-client.ts   # Claude のアダプタにつなぐ（Claude Code にログインしていること）
npx tsx pdf-review/server.ts    # PDF レビューツール（http://localhost:4600）
```

上の「必要なもの」が揃っているかは、次で確かめられます。

```
npm run doctor                  # Node.js、依存、typst、フォント、原稿が組めるか、ポート
npm run doctor -- --agent       # エージェントを起動して session/new まで（ログインの確かめ）
```

本で確かめたバージョンは ACP v1（`protocolVersion: 1`）、`@agentclientprotocol/sdk` 2.15.0、`@agentclientprotocol/claude-agent-acp` 0.118.0 です。`npm ci` を使うと、`package-lock.json` のとおりのバージョンが入ります。

本に載せているコードは、このリポジトリから抜粋しています。
