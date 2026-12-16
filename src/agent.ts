// 章のサンプルで使い回す、エージェントの起動。
// 起動するコマンドは環境変数 ACP_AGENT で変えられる（例：ACP_AGENT="gemini --acp"）。
// #region agent
import { spawn, type ChildProcess } from "node:child_process";
import { Readable, Writable } from "node:stream";
import * as acp from "@agentclientprotocol/sdk";

export const DEFAULT_AGENT = "npx -y @agentclientprotocol/claude-agent-acp@0.118.0";

export function startAgent(command = process.env.ACP_AGENT ?? DEFAULT_AGENT): {
  child: ChildProcess;
  stream: acp.Stream;
} {
  const [cmd, ...args] = command.split(" ");
  const child = spawn(cmd, args, { stdio: ["pipe", "pipe", "inherit"] });
  const stream = acp.ndJsonStream(
    Writable.toWeb(child.stdin!),
    Readable.toWeb(child.stdout!) as ReadableStream<Uint8Array>,
  );
  return { child, stream };
}
// #endregion agent
