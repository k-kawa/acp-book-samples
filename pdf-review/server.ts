// 第7章：PDF レビューツールのローカルのサーバー。
//   npx tsx pdf-review/server.ts        → http://localhost:4600
// 原稿は pdf-review/manuscript/（main.typ を組んで book.pdf を作る）
import * as http from "node:http";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { AgentBridge } from "./bridge.js";
import { ReviewStore } from "./reviews.js";
import { buildPrompt, parseReplies } from "./prompt.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "manuscript");
const pdfFile = path.join(root, "book.pdf");
const BUILD = "typst compile main.typ book.pdf";
const PORT = Number(process.env.PORT ?? 4600);

// #region sse
const clients = new Set<http.ServerResponse>();
function broadcast(event: Record<string, unknown>) {
  const data = `data: ${JSON.stringify(event)}\n\n`;
  for (const res of clients) res.write(data);
}
// #endregion sse

const store = new ReviewStore(path.join(root, "reviews.jsonl"));
const bridge = new AgentBridge(root, broadcast);
let pdfVersion = 1;
let busy = false;

const mtime = () => fs.stat(pdfFile).then((s) => s.mtimeMs, () => 0);

// #region apply
async function apply() {
  busy = true; // 最初の await より前に立てる。続けて押されても、2 つ目は 409 になる
  const before = await mtime();
  try {
    const open = (await store.list()).filter((r) => r.status === "open");
    if (open.length === 0) return;
    const { stopReason, text } = await bridge.prompt(buildPrompt(open, BUILD));
    // 取り消し・上限のときは、何も解決にしない。返事を読めなかったコメントも open のまま残る
    if (stopReason === "end_turn") {
      for (const r of parseReplies(text)) {
        if (r.done && open.some((o) => o.id === r.id)) await store.resolve(r.id, r.reply);
      }
    }
  } finally {
    // 途中で止めたときも、エラーで終わったときも、PDF が組み直されていれば画面を新しくする
    if ((await mtime()) !== before) {
      pdfVersion += 1;
      broadcast({ type: "pdf_updated", version: pdfVersion });
    }
    broadcast({ type: "reviews_changed" });
    busy = false;
  }
}
// #endregion apply

async function body(req: http.IncomingMessage): Promise<any> {
  let s = "";
  for await (const chunk of req) s += chunk;
  return s ? JSON.parse(s) : {};
}

function json(res: http.ServerResponse, status: number, data: unknown) {
  res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(data));
}

// #region guard
const allowed = [`localhost:${PORT}`, `127.0.0.1:${PORT}`];

/** よその名前で届いた要求を断る。DNS rebinding では、よそのドメインが 127.0.0.1 を指し、Host がそのドメインになる。 */
function sameHost(req: http.IncomingMessage): boolean {
  return allowed.includes(req.headers.host ?? "");
}

/** ほかのサイトのページから届いた POST を断る。ブラウザは、POST に送り元の Origin を付ける。 */
function sameOrigin(req: http.IncomingMessage): boolean {
  const origin = req.headers.origin;
  return !origin || allowed.some((h) => origin === `http://${h}`);
}
// #endregion guard

const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css" };

async function serveFile(res: http.ServerResponse, file: string) {
  try {
    const data = await fs.readFile(file);
    res.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream" }).end(data);
  } catch {
    res.writeHead(404).end();
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://${req.headers.host}`);
  const route = `${req.method} ${url.pathname}`;
  try {
    if (!sameHost(req)) return json(res, 403, { error: "localhost で開いてください" });
    if (req.method === "POST" && !sameOrigin(req)) return json(res, 403, { error: "この画面からの操作だけを受け付けます" });
    if (route === "GET /api/events") {
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
      res.write(`data: ${JSON.stringify({ type: "hello", version: pdfVersion, busy })}\n\n`);
      clients.add(res);
      req.on("close", () => clients.delete(res));
    } else if (route === "GET /api/pdf") {
      const pdf = await fs.readFile(pdfFile).catch(() => null);
      if (!pdf) return json(res, 404, { error: `PDF がありません。manuscript で ${BUILD} を流してください` });
      res.writeHead(200, { "content-type": "application/pdf", "cache-control": "no-store" }).end(pdf);
    } else if (route === "GET /api/reviews") {
      json(res, 200, await store.list());
    } else if (route === "POST /api/reviews") {
      const { page, selectedText, comment } = await body(req);
      json(res, 201, await store.add({ pdfVersion, page, selectedText, comment }));
      broadcast({ type: "reviews_changed" });
    } else if (route === "POST /api/reviews/apply") {
      if (busy) return json(res, 409, { error: "いまエージェントが作業中です" });
      apply().catch((e) => broadcast({ type: "error", message: String(e) }));
      json(res, 202, {});
    } else if (route === "POST /api/cancel") {
      await bridge.cancel();
      json(res, 202, {});
    } else if (route === "POST /api/session/new") {
      // 作業中にセッションを替えると、「止める」が動いているターンに届かなくなる
      if (busy) return json(res, 409, { error: "いまエージェントが作業中です" });
      await bridge.newSession();
      json(res, 201, {});
    } else if (req.method === "POST" && url.pathname.startsWith("/api/permissions/")) {
      const { optionId } = await body(req);
      bridge.answer(url.pathname.split("/").pop()!, optionId ?? null);
      json(res, 200, {});
    } else if (url.pathname.startsWith("/pdfjs/")) {
      const dir = url.pathname.startsWith("/pdfjs/web/") ? "web" : "build";
      await serveFile(res, path.join(here, "..", "node_modules", "pdfjs-dist", dir, path.basename(url.pathname)));
    } else if (req.method === "GET") {
      await serveFile(res, path.join(here, "public", url.pathname === "/" ? "index.html" : path.basename(url.pathname)));
    } else {
      res.writeHead(404).end();
    }
  } catch (e) {
    if (!res.headersSent) json(res, 500, { error: String(e) });
    else res.end();
  }
});

// 初めて動かすときは PDF がまだないので、先に 1 度組んでおく
if (!(await mtime())) {
  try {
    execFileSync("typst", ["compile", "main.typ", "book.pdf"], { cwd: root, stdio: "inherit" });
  } catch (e) {
    console.error(`最初の PDF を組めませんでした（typst が入っているか確かめてください）: ${e}`);
  }
}
await bridge.start();
server.listen(PORT, "127.0.0.1", () => console.error(`http://localhost:${PORT}`));

// #region shutdown
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    bridge.stop(); // エージェントの子プロセスを止めてから終わる
    server.close();
    process.exit(0);
  });
}
// #endregion shutdown
