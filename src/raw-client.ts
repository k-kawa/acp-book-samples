// 第3章：SDK を使わずに、JSON を 1 行ずつ書いて読むだけのクライアント。
//   npx tsx src/raw-client.ts <作業ディレクトリ> <エージェントのコマンド> [引数...]
// #region raw
// #region spawn
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";

const [cwd, command, ...args] = process.argv.slice(2);
const agent = spawn(command, args, { stdio: ["pipe", "pipe", "inherit"] });
// #endregion spawn

// #region send
// 返事を待っているリクエスト（id → 受け取ったら呼ぶ関数）
const waiting = new Map<number, (msg: any) => void>();
let nextId = 1;

function send(msg: object) {
  agent.stdin.write(JSON.stringify(msg) + "\n"); // 1 行に 1 つ。整形しない
}

function request(method: string, params: object): Promise<any> {
  const id = nextId++;
  send({ jsonrpc: "2.0", id, method, params });
  return new Promise((resolve) => waiting.set(id, resolve));
}
// #endregion send

// #region receive
createInterface({ input: agent.stdout }).on("line", (line) => {
  const msg = JSON.parse(line);
  if ("id" in msg && !("method" in msg)) {
    // こちらが送ったリクエストへの返事
    waiting.get(msg.id)?.(msg);
    waiting.delete(msg.id);
  } else if (msg.method === "session/update") {
    // id のない通知。返事はしない
    const u = msg.params.update;
    if (u.sessionUpdate === "agent_message_chunk") process.stdout.write(u.content.text ?? "");
    else console.error(`[${u.sessionUpdate}]`);
  } else if ("id" in msg) {
    // エージェントからのリクエスト（逆向き）。この章では何も許さず、エラーで返す
    send({ jsonrpc: "2.0", id: msg.id, error: { code: -32601, message: "Method not found" } });
  }
});
// #endregion receive
// #endregion raw

// #region handshake
const init = await request("initialize", {
  protocolVersion: 1,
  clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
  clientInfo: { name: "raw-client", version: "0.1.0" },
});
console.error("agentCapabilities:", JSON.stringify(init.result.agentCapabilities));

const session = await request("session/new", { cwd, mcpServers: [] });
const sessionId = session.result.sessionId;

const done = await request("session/prompt", {
  sessionId,
  prompt: [{ type: "text", text: "このディレクトリのファイル構成を1行で教えて" }],
});
console.error(`\nstopReason: ${done.result.stopReason}`);
agent.stdin.end();
// #endregion handshake
