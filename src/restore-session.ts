// 第6章：前の会話の続きを始める。session/load に対応していないエージェントには、
// クライアントが残しておいた記録を、新しいセッションの最初のプロンプトに差し込む。
//   npx tsx src/restore-session.ts new "<頼みごと>"        新しいセッションで頼む
//   npx tsx src/restore-session.ts continue "<頼みごと>"   続きを頼む（load できなければ記録を差し込む）
// ACP_NO_LOAD=1 を付けると、load に対応したエージェントでも、差し込むほうを試せる。
import * as fs from "node:fs/promises";
import * as acp from "@agentclientprotocol/sdk";
import { startAgent } from "./agent.js";

const [command, text] = process.argv.slice(2);
const cwd = process.cwd();
const SESSION_FILE = ".acp-session";
const HISTORY_FILE = ".acp-history.jsonl";

// #region record
// クライアントの側に残す会話の記録。1 行に 1 つの発言
type Entry = { role: "user" | "agent"; text: string };

async function readHistory(): Promise<Entry[]> {
  const body = await fs.readFile(HISTORY_FILE, "utf8").catch(() => "");
  return body.split("\n").filter(Boolean).map((line) => JSON.parse(line) as Entry);
}

async function appendHistory(entry: Entry) {
  await fs.appendFile(HISTORY_FILE, JSON.stringify(entry) + "\n");
}
// #endregion record

// #region preface
/** 記録の新しいほうから、決めた長さに収まる分だけを、最初のプロンプトに添える文にする。1 行も入らなければ null。 */
function buildPreface(history: Entry[], maxChars = 4000): string | null {
  const lines: string[] = [];
  let length = 0;
  for (const entry of history.toReversed()) {
    const line = `${entry.role === "user" ? "利用者" : "エージェント"}：${entry.text}`;
    if (length + line.length > maxChars) continue; // 長すぎる 1 行は飛ばし、それより古い短い行を見続ける
    lines.unshift(line);
    length += line.length;
  }
  if (lines.length === 0) return null;
  return `これは、前のセッションの会話の記録です。続きとして扱ってください。\n\n${lines.join("\n")}`;
}
// #endregion preface

const { child, stream } = startAgent();
let replaying = false;
let answer = ""; // 今のターンでエージェントが書いた文

const app = acp
  .client({ name: "restore-session" })
  .onNotification("session/update", ({ params }) => {
    const u = params.update;
    if (replaying) return; // 画面には、手元の記録から描き直す
    if (u.sessionUpdate === "agent_message_chunk" && u.content.type === "text") {
      answer += u.content.text;
      process.stdout.write(u.content.text);
    }
  });

await app.connectWith(stream, async (agent) => {
  const init = await agent.request("initialize", {
    protocolVersion: acp.PROTOCOL_VERSION,
    clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
  });
  const canLoad = init.agentCapabilities?.loadSession === true && !process.env.ACP_NO_LOAD;

  // #region restore
  let sessionId: string;
  const prompt: acp.ContentBlock[] = [];
  if (command !== "continue") {
    // 新しい仕事。記録も新しくする
    sessionId = (await agent.request("session/new", { cwd, mcpServers: [] })).sessionId;
    await fs.rm(HISTORY_FILE, { force: true });
  } else if (canLoad) {
    // エージェントが覚えている。sessionId を渡して開き直す
    sessionId = (await fs.readFile(SESSION_FILE, "utf8")).trim();
    replaying = true;
    await agent.request("session/load", { sessionId, cwd, mcpServers: [] });
    replaying = false;
  } else {
    // エージェントは覚えていない。新しいセッションに、手元の記録を添える
    sessionId = (await agent.request("session/new", { cwd, mcpServers: [] })).sessionId;
    const preface = buildPreface(await readHistory());
    if (preface) prompt.push({ type: "text", text: preface });
    else console.error("[記録] 添えられる記録がありません。前の会話を知らない新しいセッションとして始めます");
  }
  await fs.writeFile(SESSION_FILE, sessionId);
  prompt.push({ type: "text", text });
  // #endregion restore

  // #region turn
  const result = await agent.request("session/prompt", { sessionId, prompt });
  if (result.stopReason === "end_turn") {
    await appendHistory({ role: "user", text });
    await appendHistory({ role: "agent", text: answer });
  }
  // #endregion turn
  console.error(`\n--- 終わり（stopReason: ${result.stopReason}）---`);
});
child.kill();
