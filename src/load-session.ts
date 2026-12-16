// 第6章：保存しておいた sessionId で、前の会話を session/load で開き直す。
//   npx tsx src/load-session.ts new "<頼みごと>"      新しいセッションで頼み、sessionId を .acp-session に残す
//   npx tsx src/load-session.ts load "<頼みごと>"     .acp-session のセッションを開き直して頼む
import * as fs from "node:fs/promises";
import * as acp from "@agentclientprotocol/sdk";
import { startAgent } from "./agent.js";

const [command, text] = process.argv.slice(2);
const cwd = process.cwd();
const { child, stream } = startAgent();
let replaying = false;

const app = acp
  .client({ name: "load-session" })
  .onNotification("session/update", ({ params }) => {
    const u = params.update;
    const mark = replaying ? "[再生] " : "";
    if (u.sessionUpdate === "user_message_chunk" && u.content.type === "text") {
      console.error(`${mark}あなた：${u.content.text}`);
    } else if (u.sessionUpdate === "agent_message_chunk" && u.content.type === "text") {
      process.stdout.write(mark ? `${mark}${u.content.text}\n` : u.content.text);
    }
  });

await app.connectWith(stream, async (agent) => {
  const init = await agent.request("initialize", {
    protocolVersion: acp.PROTOCOL_VERSION,
    clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
  });
  // #region load
  let sessionId: string;
  if (command === "load") {
    if (!init.agentCapabilities?.loadSession) {
      throw new Error("このエージェントは session/load に対応していません");
    }
    sessionId = (await fs.readFile(".acp-session", "utf8")).trim();
    replaying = true; // 返事が来るまでに届く session/update は、前の会話の再生
    await agent.request("session/load", { sessionId, cwd, mcpServers: [] });
    replaying = false;
  } else {
    sessionId = (await agent.request("session/new", { cwd, mcpServers: [] })).sessionId;
    await fs.writeFile(".acp-session", sessionId);
  }
  // #endregion load
  const result = await agent.request("session/prompt", {
    sessionId,
    prompt: [{ type: "text", text }],
  });
  console.error(`\n--- 終わり（stopReason: ${result.stopReason}）---`);
});
child.kill();
