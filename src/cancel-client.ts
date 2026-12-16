// 第4章：動いているターンを取り消し、stopReason ごとに次の動きを決めるクライアント。
//   npx tsx src/cancel-client.ts "<頼みごと>"
// エージェントが動いているあいだに Enter を押すと、session/cancel を送る。
// 試験用：ACP_CANCEL_AFTER_MS=8000 のように付けると、プロンプトを送ってからその時間（ミリ秒）で取り消す
import * as acp from "@agentclientprotocol/sdk";
import { startAgent } from "./agent.js";

const { child, stream } = startAgent();
let cancelRequested = false;
const usingDefault = process.argv[2] === undefined;

// #region stop
/** stopReason ごとに、利用者に見せる言葉を決める。 */
function describeStop(stopReason: acp.StopReason): string {
  switch (stopReason) {
    case "end_turn":
      return "終わりました。次の頼みごとを送れます";
    case "cancelled":
      return "取り消しました。ここまでの出力は残っています";
    case "max_tokens":
      return "トークンの上限で止まりました。続きを頼めます";
    case "max_turn_requests":
      return "1 ターンの中で、モデルへのリクエストの数が上限に届きました。続きを頼めます";
    case "refusal":
      return "エージェントが続けるのを断りました";
    default: {
      // 値が増えたら、ここで型のエラーになって気づける
      const unknown: never = stopReason;
      return `知らない stopReason です：${String(unknown)}`;
    }
  }
}
// #endregion stop

const app = acp
  .client({ name: "cancel-client" })
  .onNotification("session/update", ({ params }) => {
    const update = params.update;
    if (update.sessionUpdate === "agent_message_chunk" && update.content.type === "text") {
      process.stdout.write(update.content.text);
    } else if (update.sessionUpdate === "tool_call") {
      console.error(`\n[ツール] ${update.kind}: ${update.title}（${update.status}）`);
    }
  })
  // #region permission
  .onRequest("session/request_permission", ({ params }) => {
    // 取り消したあとに届いた許可の確認には、cancelled で答える（クライアントの役目）
    if (cancelRequested) return { outcome: { outcome: "cancelled" } };
    // 聞かずに許すのは、既定の頼み（sleep 30）のときだけ。自分の頼みを渡したときは、何も許さない
    if (!usingDefault) return { outcome: { outcome: "cancelled" } };
    const allow = params.options.find((o) => o.kind === "allow_once");
    if (!allow) return { outcome: { outcome: "cancelled" } };
    return { outcome: { outcome: "selected", optionId: allow.optionId } };
  });
// #endregion permission

const text = process.argv[2] ?? "シェルで sleep 30 を実行して、終わったら「終わりました」と言って";
await app.connectWith(stream, async (agent) => {
  await agent.request("initialize", {
    protocolVersion: acp.PROTOCOL_VERSION,
    clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
    clientInfo: { name: "cancel-client", version: "0.1.0" },
  });
  const session = await agent.request("session/new", { cwd: process.cwd(), mcpServers: [] });

  // #region cancel
  const cancel = () => {
    if (cancelRequested) return;
    cancelRequested = true;
    console.error("\n[session/cancel を送ります]");
    // 通知なので、返事は来ない。結果は session/prompt の返事で分かる
    void agent.notify("session/cancel", { sessionId: session.sessionId });
  };
  process.stdin.once("data", cancel); // Enter で取り消す
  const afterMs = Number(process.env.ACP_CANCEL_AFTER_MS);
  const timer = afterMs > 0 ? setTimeout(cancel, afterMs) : undefined;

  console.error("（Enter を押すと取り消します）");
  const result = await agent.request("session/prompt", {
    sessionId: session.sessionId,
    prompt: [{ type: "text", text }],
  });
  clearTimeout(timer);
  process.stdin.off("data", cancel);
  console.error(`\n--- ${describeStop(result.stopReason)}（stopReason: ${result.stopReason}）---`);
  // #endregion cancel
});
process.stdin.pause();
child.kill();
