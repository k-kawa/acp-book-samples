// 第6章：同じセッションへのプロンプトを 1 つずつ送る。
//   npx tsx src/prompt-queue.ts
// 2 つの頼みを続けて入れても、前のターンが終わってから次の session/prompt を送る。
import * as acp from "@agentclientprotocol/sdk";
import { startAgent } from "./agent.js";

// #region queue
// セッションごとの列の最後尾。前のターンが終わると解決する Promise を持つ
const tails = new Map<string, Promise<unknown>>();

/** 同じ sessionId の仕事を、入れた順に 1 つずつ動かす。 */
function enqueue<T>(sessionId: string, run: () => Promise<T>): Promise<T> {
  const previous = tails.get(sessionId) ?? Promise.resolve();
  const next = previous.then(run);
  // 最後尾には、失敗を受け止めたあとの Promise を入れる。前が失敗しても、次は動く
  tails.set(sessionId, next.catch(() => {}));
  return next;
}
// #endregion queue

const started = Date.now();
const log = (message: string) =>
  console.error(`[${((Date.now() - started) / 1000).toFixed(1).padStart(5)} 秒] ${message}`);

const { child, stream } = startAgent();
const app = acp.client({ name: "prompt-queue" }).onNotification("session/update", ({ params }) => {
  const u = params.update;
  if (u.sessionUpdate === "agent_message_chunk" && u.content.type === "text") {
    process.stdout.write(u.content.text);
  }
});

await app.connectWith(stream, async (agent) => {
  await agent.request("initialize", {
    protocolVersion: acp.PROTOCOL_VERSION,
    clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
  });
  const { sessionId } = await agent.request("session/new", { cwd: process.cwd(), mcpServers: [] });

  // #region send
  const send = (text: string) =>
    enqueue(sessionId, async () => {
      log(`送る：${text}`);
      const result = await agent.request("session/prompt", {
        sessionId,
        prompt: [{ type: "text", text }],
      });
      log(`終わり（${result.stopReason}）：${text}`);
      return result;
    });

  // ボタンを続けて 2 回押したのと同じ。待たずに 2 つ入れる
  await Promise.all([
    send("1 から 5 まで、1 行に 1 つずつ数えて。ほかは何も書かないで"),
    send("続きを 10 まで。ほかは何も書かないで"),
  ]);
  // #endregion send
});
child.kill();
