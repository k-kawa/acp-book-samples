// 第5章：許可の確認を端末で聞き、fs/* を作業ディレクトリの中だけで受けるクライアント。
//   npx tsx src/fs-client.ts "<頼みごと>"
// 環境変数 ACP_MODE を付けると、セッションを作ったあとでそのモードに切り替える（例：ACP_MODE=default）
import * as fs from "node:fs/promises";
import { createInterface } from "node:readline/promises";
import * as acp from "@agentclientprotocol/sdk";
import { startAgent } from "./agent.js";
import { assertInside, sliceLines } from "./workspace.js";

const root = process.cwd();
const { child, stream } = startAgent();
const tty = createInterface({ input: process.stdin, output: process.stderr });

// 試験用：ACP_AUTO_KIND=allow_once などを付けると、端末で聞かずにその種類の選択肢を選ぶ
const autoKind = process.env.ACP_AUTO_KIND;

// #region permission
async function askUser(params: acp.RequestPermissionRequest): Promise<string | null> {
  const { toolCall, options } = params;
  console.error(`\nエージェントが許可を求めています：${toolCall.title ?? toolCall.toolCallId}`);
  options.forEach((o, i) => console.error(`  ${i + 1}. ${o.name}（${o.kind}）`));
  if (autoKind) return options.find((o) => o.kind === autoKind)?.optionId ?? null;
  const answer = await tty.question("番号を選んでください（空で取り消し）：");
  const picked = options[Number(answer) - 1];
  return picked ? picked.optionId : null;
}
// #endregion permission

const app = acp
  .client({ name: "fs-client" })
  .onNotification("session/update", ({ params }) => {
    const u = params.update;
    if (u.sessionUpdate === "agent_message_chunk" && u.content.type === "text") {
      process.stdout.write(u.content.text);
    } else if (u.sessionUpdate === "tool_call") {
      console.error(`\n[ツール] ${u.kind}: ${u.title}`);
    }
  })
  // #region handlers
  .onRequest("session/request_permission", async ({ params }) => {
    const optionId = await askUser(params);
    if (!optionId) return { outcome: { outcome: "cancelled" } };
    return { outcome: { outcome: "selected", optionId } };
  })
  .onRequest("fs/read_text_file", async ({ params }) => {
    const file = await assertInside(root, params.path);
    const content = await fs.readFile(file, "utf8").catch((e) => {
      // ないファイルは -32002（Resource not found）で知らせる
      if (e.code === "ENOENT") throw acp.RequestError.resourceNotFound(params.path);
      throw e;
    });
    return { content: sliceLines(content, params.line, params.limit) };
  })
  .onRequest("fs/write_text_file", async ({ params }) => {
    const file = await assertInside(root, params.path);
    await fs.writeFile(file, params.content, "utf8");
    console.error(`[書き込み] ${file}`); // 自作アプリなら、ここで画面に知らせる
    return {};
  });
// #endregion handlers

const text = process.argv[2] ?? "hello.txt に「こんにちは」と書いて";
await app.connectWith(stream, async (agent) => {
  await agent.request("initialize", {
    protocolVersion: acp.PROTOCOL_VERSION,
    // #region caps
    clientCapabilities: { fs: { readTextFile: true, writeTextFile: true }, terminal: false },
    // #endregion caps
    clientInfo: { name: "fs-client", version: "0.1.0" },
  });
  const session = await agent.request("session/new", { cwd: root, mcpServers: [] });
  const mode = process.env.ACP_MODE;
  if (mode && session.modes?.availableModes.some((m) => m.id === mode)) {
    await agent.request("session/set_mode", { sessionId: session.sessionId, modeId: mode });
  }
  const result = await agent.request("session/prompt", {
    sessionId: session.sessionId,
    prompt: [{ type: "text", text }],
  });
  console.error(`\n--- 終わり（stopReason: ${result.stopReason}）---`);
});
tty.close();
child.kill();
