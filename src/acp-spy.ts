// 第3章：クライアントとエージェントのあいだに挟み、行き来する JSON を向きの印つきでファイルに残す。
//   npx tsx src/acp-spy.ts <ログのファイル> <エージェントのコマンド> [引数...]
// クライアントからはこのスクリプトを「エージェント」として起動する。
// #region spy
import { spawn } from "node:child_process";
import { createWriteStream } from "node:fs";
import { createInterface } from "node:readline";

const [logPath, command, ...args] = process.argv.slice(2);
if (!logPath || !command) {
  console.error("使い方：acp-spy <ログのファイル> <エージェントのコマンド> [引数...]");
  process.exit(2);
}
const log = createWriteStream(logPath, { flags: "a" });
const agent = spawn(command, args, { stdio: ["pipe", "pipe", "inherit"] });

// クライアント → エージェント（このプロセスの標準入力から、エージェントの標準入力へ）
createInterface({ input: process.stdin }).on("line", (line) => {
  log.write(`C->A ${line}\n`);
  agent.stdin.write(line + "\n");
});
// エージェント → クライアント（エージェントの標準出力から、このプロセスの標準出力へ）
createInterface({ input: agent.stdout }).on("line", (line) => {
  log.write(`A->C ${line}\n`);
  process.stdout.write(line + "\n");
});

process.stdin.on("end", () => agent.stdin.end());
// 記録を書き終えてから終わる（すぐ exit すると、最後の行が落ちることがある）
agent.on("close", (code) => log.end(() => process.exit(code ?? 0)));
// #endregion spy
