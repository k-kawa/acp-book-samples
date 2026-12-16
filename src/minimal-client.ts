// 第4章：公式の TypeScript SDK（@agentclientprotocol/sdk）で作る、いちばん小さいクライアント。
//   npx tsx src/minimal-client.ts "<頼みごと>"
// 作業ディレクトリ（cwd）は、このコマンドを流したディレクトリ。
// #region spawn
import { spawn } from "node:child_process";
import { Readable, Writable } from "node:stream";
import * as acp from "@agentclientprotocol/sdk";

// 1. エージェント（ここでは Claude のアダプタ）を子プロセスとして起動する
const agentProcess = spawn("npx", ["-y", "@agentclientprotocol/claude-agent-acp@0.118.0"], {
  stdio: ["pipe", "pipe", "inherit"], // 標準エラー出力は、そのまま端末に出す
});

// 2. 標準入出力を Web Streams にして、1 行 1 メッセージのストリームを作る
const stream = acp.ndJsonStream(
  Writable.toWeb(agentProcess.stdin), // こちらが書く先（エージェントの標準入力）
  Readable.toWeb(agentProcess.stdout) as ReadableStream<Uint8Array>, // こちらが読む元
);
// #endregion spawn

// #region handlers
// 3. エージェントから届く通知と、逆向きのリクエストの受け手を登録する
const app = acp
  .client({ name: "minimal-client" })
  .onNotification("session/update", ({ params }) => {
    const update = params.update;
    if (update.sessionUpdate === "agent_message_chunk" && update.content.type === "text") {
      process.stdout.write(update.content.text);
    } else if (update.sessionUpdate === "tool_call") {
      console.error(`\n[ツール] ${update.kind}: ${update.title}（${update.status}）`);
    }
  })
  .onRequest("session/request_permission", ({ params }) => {
    // 第5章で作り直す。ここでは「今回だけ許す」を選ぶ
    const allow = params.options.find((o) => o.kind === "allow_once");
    if (!allow) return { outcome: { outcome: "cancelled" } };
    return { outcome: { outcome: "selected", optionId: allow.optionId } };
  });
// #endregion handlers

// #region run
// 4. つないでから、初期化 → セッション → プロンプトの順に呼ぶ
const text = process.argv[2] ?? "このディレクトリの package.json の依存を短く説明して";
await app.connectWith(stream, async (agent) => {
  const init = await agent.request("initialize", {
    protocolVersion: acp.PROTOCOL_VERSION,
    clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
    clientInfo: { name: "minimal-client", version: "0.1.0" },
  });
  console.error("つながった：", init.agentInfo?.name, init.agentInfo?.version);

  const session = await agent.request("session/new", { cwd: process.cwd(), mcpServers: [] });
  console.error("セッション：", session.sessionId);

  const result = await agent.request("session/prompt", {
    sessionId: session.sessionId,
    prompt: [{ type: "text", text }],
  });
  console.error(`\n--- 終わり（stopReason: ${result.stopReason}）---`);
});
agentProcess.kill();
// #endregion run
