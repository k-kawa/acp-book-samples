# acp-book-samples

『Agent Client Protocol 入門』のサンプルのコードです（TypeScript、Node.js）。

| 場所 | 中身 |
| --- | --- |
| `src/` | 章ごとの小さなクライアント（第3章〜第6章） |
| `pdf-review/` | 第7章の PDF レビューツール |

## 動かし方

```
npm ci
npx tsc --noEmit                # 型の確かめ
npx tsx src/minimal-client.ts   # Claude のアダプタにつなぐ（Claude Code にログインしていること）
npx tsx pdf-review/server.ts    # PDF レビューツール（http://localhost:4600）
```

PDF レビューツールには、npm の依存のほかに [Typst](https://github.com/typst/typst) と、原稿の `main.typ` が使うフォント（Hiragino Mincho ProN）が要ります。揃っているかは次で確かめられます。

```
npm run doctor                  # Node.js、依存、typst、フォント、原稿が組めるか、ポート
npm run doctor -- --agent       # エージェントを起動して session/new まで（ログインの確かめ）
```

本で確かめたバージョンは ACP v1（`protocolVersion: 1`）、`@agentclientprotocol/sdk` 2.15.0、`@agentclientprotocol/claude-agent-acp` 0.118.0 です。`npm ci` を使うと、`package-lock.json` のとおりのバージョンが入ります。

本に載せているコードは、このリポジトリから抜粋しています。
