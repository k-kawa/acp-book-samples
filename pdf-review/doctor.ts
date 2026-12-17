// 第7章：PDF レビューツールを動かす前に、要るものが揃っているかを確かめる。
//   npx tsx pdf-review/doctor.ts            → 道具と原稿を確かめる
//   npx tsx pdf-review/doctor.ts --agent    → エージェントを起動して session/new まで確かめる
// 揃っていなければ、終了コード 1 で終わる。
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as net from "node:net";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "manuscript");
const PORT = Number(process.env.PORT ?? 4600);

type Result = { ok: boolean; warn?: boolean; label: string; detail: string; hint?: string };
const results: Result[] = [];
const pass = (label: string, detail: string) => results.push({ ok: true, label, detail });
const warn = (label: string, detail: string, hint?: string) =>
  results.push({ ok: true, warn: true, label, detail, hint });
const fail = (label: string, detail: string, hint?: string) => results.push({ ok: false, label, detail, hint });

/** PATH からコマンドを探す。見つからなければ null。 */
function which(cmd: string): string | null {
  if (!cmd) return null;
  const candidates = cmd.includes("/")
    ? [cmd]
    : (process.env.PATH ?? "").split(path.delimiter).filter(Boolean).map((dir) => path.join(dir, cmd));
  for (const p of candidates) {
    try {
      fs.accessSync(p, fs.constants.X_OK);
      if (fs.statSync(p).isFile()) return p; // 同じ名前のディレクトリは数えない
    } catch {}
  }
  return null;
}

// 1. Node.js（package.json の engines は >=22）
const major = Number(process.versions.node.split(".")[0]);
if (major >= 22) pass("Node.js", `v${process.versions.node}`);
else fail("Node.js", `v${process.versions.node}（22 以上が要る）`, "Node.js 22 以上を入れてください");

// 2. npm の依存（npm ci で入る）
for (const pkg of ["@agentclientprotocol/sdk", "@agentclientprotocol/claude-agent-acp", "pdfjs-dist", "tsx"]) {
  try {
    const pj = path.join(here, "..", "node_modules", pkg, "package.json");
    const { version } = JSON.parse(fs.readFileSync(pj, "utf8"));
    pass(pkg, version);
  } catch {
    fail(pkg, "入っていない", "リポジトリの直下で npm ci を流してください");
  }
}

// 3. typst
const typst = which("typst");
if (!typst) {
  fail("typst", "PATH にない", "brew install typst（ほかの入れ方は https://github.com/typst/typst#installation）");
} else {
  const v = spawnSync(typst, ["--version"], { encoding: "utf8" });
  if (v.error || v.status !== 0) {
    fail("typst", `${typst} を実行できない`, String(v.error ?? v.stderr).trim());
  } else {
    pass("typst", `${v.stdout.trim()}（${typst}）`);
    checkManuscript(typst);
  }
}

/** 原稿が使うフォントと、原稿が組めるかを確かめる。 */
function checkManuscript(typst: string) {
  // 4. 原稿が使うフォント（main.typ の font: "..." を読む）
  let main: string;
  try {
    main = fs.readFileSync(path.join(root, "main.typ"), "utf8");
  } catch (e) {
    fail("原稿", `${path.join(root, "main.typ")} を読めない`, String(e));
    return;
  }
  const fonts = [...main.matchAll(/font:\s*(?:\(([^)]*)\)|"([^"]+)")/g)].flatMap((m) =>
    m[2] ? [m[2]] : [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]),
  );
  const list = spawnSync(typst, ["fonts"], { encoding: "utf8" });
  const installed = new Set((list.stdout ?? "").split("\n").map((s) => s.trim()));
  for (const font of new Set(fonts)) {
    if (installed.has(font)) pass(`フォント ${font}`, "typst から見える");
    else
      fail(`フォント ${font}`, "typst から見えない", "フォントを入れるか、main.typ の font を手元にあるものに変えてください（typst fonts で一覧）");
  }

  // 5. 原稿を実際に組む（book.pdf は上書きせず、一時ディレクトリに出して消す）
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pdf-review-doctor-"));
  try {
    const c = spawnSync(typst, ["compile", "main.typ", path.join(tmp, "book.pdf")], { cwd: root, encoding: "utf8" });
    const stderr = (c.stderr ?? "").trim();
    const warnings = stderr.split("\n").filter((l) => l.startsWith("warning:"));
    if (c.error || c.status !== 0) fail("原稿を組む", "typst compile が失敗した", String(c.error ?? stderr));
    else if (warnings.length) warn("原稿を組む", "組めたが警告がある", warnings.join("\n"));
    else pass("原稿を組む", "typst compile main.typ が通る");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

// 6. エージェントを起動するコマンド（ACP_AGENT で変えられる）
// src/agent.ts は SDK を読み込むので、依存が入っていないときは確かめられない
const agent = await import("../src/agent.js").catch(() => null);
const agentCommand = process.env.ACP_AGENT ?? agent?.DEFAULT_AGENT ?? "";
let agentFound = false;
if (!agent) {
  fail("エージェントのコマンド", "依存が入っていないので確かめられない", "先に npm ci を流してください");
} else {
  const agentBin = agentCommand.split(" ")[0];
  agentFound = which(agentBin) !== null;
  if (agentFound) pass("エージェントのコマンド", agentCommand);
  else if (!agentBin) fail("エージェントのコマンド", "ACP_AGENT が空", "ACP_AGENT を消すか、コマンドを入れてください");
  else fail("エージェントのコマンド", `${agentBin} が PATH にない（ACP_AGENT="${agentCommand}"）`, "ACP_AGENT を確かめてください");
}

// 7. ポート
const free = await new Promise<boolean>((resolve) => {
  const s = net.createServer().once("error", () => resolve(false));
  s.listen(PORT, "127.0.0.1", () => s.close(() => resolve(true)));
});
if (free) pass(`ポート ${PORT}`, "空いている");
else fail(`ポート ${PORT}`, "使われている", `lsof -iTCP:${PORT} -sTCP:LISTEN で相手を確かめるか、PORT=4601 のように変えてください`);

// 8. --agent：エージェントを起動して、initialize と session/new が返るか
//    initialize はログインしていなくても返る。ログインが要るかは session/new で分かる
if (process.argv.includes("--agent") && agent && agentFound) {
  const acp = await import("@agentclientprotocol/sdk");
  const { child, stream } = agent.startAgent(agentCommand);
  const connection = acp.client({ name: "pdf-review-doctor" }).connect(stream);
  const died = new Promise<never>((_, reject) => {
    child.once("error", reject); // 起動できなかったとき
    child.once("exit", (code) => reject(new Error(`エージェントが終わった（終了コード ${code}）`)));
  });
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("60 秒で返らなかった")), 60_000);
  });
  const wait = <T>(p: Promise<T>) => Promise.race([p, died, timeout]);
  try {
    const res = await wait(
      connection.agent.request("initialize", {
        protocolVersion: acp.PROTOCOL_VERSION,
        clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
        clientInfo: { name: "pdf-review-doctor", version: "0.1.0" },
      }),
    );
    const name = res.agentInfo ? `${res.agentInfo.name} ${res.agentInfo.version}` : "名前なし";
    pass("エージェントの initialize", `${name}、protocolVersion ${res.protocolVersion}`);
    try {
      await wait(connection.agent.request("session/new", { cwd: root, mcpServers: [] }));
      pass("エージェントの session/new", "セッションを作れる（ログインも済んでいる）");
    } catch (e) {
      fail("エージェントの session/new", errorText(e), "Claude のアダプタなら、Claude Code にログインしているか確かめてください");
    }
  } catch (e) {
    fail("エージェントの initialize", errorText(e), "ACP_AGENT のコマンドが ACP を話すか確かめてください");
  } finally {
    clearTimeout(timer);
    died.catch(() => {}); // 止めたときの exit を、未処理の reject にしない
    connection.close();
    child.kill();
  }
}

function errorText(e: unknown): string {
  if (e instanceof Error) return e.message;
  return typeof e === "object" ? JSON.stringify(e) : String(e);
}

// 結果
for (const r of results) {
  const mark = !r.ok ? "✗" : r.warn ? "!" : "✓";
  console.log(`${mark} ${r.label}: ${r.detail}`);
  if (r.hint && (!r.ok || r.warn)) console.log(r.hint.replace(/^/gm, "    "));
}
const failed = results.filter((r) => !r.ok).length;
console.log(failed ? `\n${failed} 件が揃っていません。` : "\n揃っています。npx tsx pdf-review/server.ts で起動できます。");
if (!process.argv.includes("--agent") && !failed)
  console.log("（エージェントの起動まで確かめるときは --agent を付けてください）");
process.exit(failed ? 1 : 0);
