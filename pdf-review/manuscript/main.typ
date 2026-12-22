#set page(paper: "a5", margin: 18mm)
#set text(font: "Hiragino Mincho ProN", size: 10pt, lang: "ja")
#set par(justify: true, leading: 0.9em)

= ACP とは何か

ACPは新しいAIプロバイダである。エディタから Claude Code や Antigravity CLI を呼び出すために使います。

ACP の通信は JSON-RPC 2.0 で、標準入出力の上を 1 行に 1 つのメッセージが流れます。クライアントがエージェントを子プロセスとして起動するので、HTTP のサーバーを立てる必要はありません。

= セッション

セッションは、会話の記憶の単位です。session/new で作り、session/prompt で頼みごとを送ります。同じセッションの中では、前のやり取りが引き継がれます。
