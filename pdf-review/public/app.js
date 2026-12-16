// 第7章：PDF レビューツールの画面。PDF を描き、選んだ文にコメントを付け、サーバーの SSE を受ける。
import * as pdfjs from "/pdfjs/pdf.mjs";
pdfjs.GlobalWorkerOptions.workerSrc = "/pdfjs/pdf.worker.mjs";

const $ = (id) => document.getElementById(id);
let version = 1;

// #region render
async function renderPdf() {
  const keep = $("pages").scrollTop; // 再描画しても、読んでいた場所を保つ
  const doc = await pdfjs.getDocument(`/api/pdf?v=${version}`).promise;
  const pages = document.createDocumentFragment();
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const viewport = page.getViewport({ scale: 1.4 });
    const div = Object.assign(document.createElement("div"), { className: "page" });
    div.dataset.page = String(n);
    div.style.width = `${viewport.width}px`;
    div.style.height = `${viewport.height}px`;
    div.style.setProperty("--scale-factor", "1.4");
    div.style.setProperty("--total-scale-factor", "1.4");
    const canvas = document.createElement("canvas");
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    const text = Object.assign(document.createElement("div"), { className: "textLayer" });
    div.append(canvas, text);
    pages.append(div);
    await page.render({ canvas, viewport }).promise;
    await new pdfjs.TextLayer({ textContentSource: page.streamTextContent(), container: text, viewport }).render();
  }
  $("pages").replaceChildren(pages);
  $("pages").scrollTop = keep;
}
// #endregion render

// #region select
$("pages").addEventListener("mouseup", () => {
  const sel = window.getSelection();
  const selectedText = sel?.toString().replace(/\s+/g, "").trim();
  const pageDiv = sel?.anchorNode?.parentElement?.closest(".page");
  if (!selectedText || !pageDiv) return;
  $("quote").textContent = `「${selectedText}」`;
  $("comment").value = "";
  $("compose").showModal();
  $("compose").onclose = async () => {
    if ($("compose").returnValue !== "ok" || !$("comment").value.trim()) return;
    await fetch("/api/reviews", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ page: Number(pageDiv.dataset.page), selectedText, comment: $("comment").value }),
    });
  };
});
// #endregion select

async function renderReviews() {
  const reviews = await (await fetch("/api/reviews")).json();
  const item = (r) => {
    const li = document.createElement("li");
    li.innerHTML = `<div>p.${r.page}　${escape(r.comment)}</div><div class="quote">「${escape(r.selectedText)}」</div>`;
    if (r.reply) li.innerHTML += `<div class="reply">AI：${escape(r.reply)}</div>`;
    return li;
  };
  $("open").replaceChildren(...reviews.filter((r) => r.status === "open").map(item));
  $("resolved").replaceChildren(...reviews.filter((r) => r.status === "resolved").map(item));
}
const escape = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

function setBusy(busy) {
  $("apply").disabled = busy; // 作業中は送れないようにする
  $("reset").disabled = busy; // 作業中にセッションを替えると、「止める」が届かなくなる
  $("cancel").disabled = !busy;
  $("status").textContent = busy ? "エージェントが作業中…" : "待機中";
}

function log(text) {
  const li = document.createElement("li");
  li.textContent = text;
  $("log").prepend(li);
}

// #region progress
const calls = new Map(); // toolCallId → 画面の 1 行と、これまでに届いた欄
function showProgress(ev) {
  let call = calls.get(ev.toolCallId);
  if (!call) {
    call = { li: document.createElement("li") };
    calls.set(ev.toolCallId, call);
    $("log").prepend(call.li);
  }
  // tool_call_update は変わった欄だけを持つので、前の値に重ねる
  for (const key of ["kind", "title", "status"]) if (ev[key] != null) call[key] = ev[key];
  call.li.textContent = `${call.kind ?? ""} ${call.title ?? ""}${call.status ? `（${call.status}）` : ""}`;
}
// #endregion progress

// #region events
const events = new EventSource("/api/events");
events.onmessage = async (e) => {
  const ev = JSON.parse(e.data);
  switch (ev.type) {
    case "hello": version = ev.version; setBusy(ev.busy); await renderReviews(); await renderPdf(); break;
    case "turn_started": setBusy(true); break;
    case "turn_ended": setBusy(false); $("permission").replaceChildren(); log(`ターン終わり（${ev.stopReason}）`); break;
    case "agent_progress": showProgress(ev); break;
    case "pdf_updated": version = ev.version; await renderPdf(); log(`PDF を v${ev.version} に更新`); break;
    case "reviews_changed": await renderReviews(); break;
    case "permission": askPermission(ev); break;
    case "error": log(`エラー：${ev.message}`); setBusy(false); $("permission").replaceChildren(); break;
  }
};
// #endregion events

// #region permission
function askPermission(ev) {
  // 確認ごとに枠を 1 つ足す。続けて届いても、前の確認が隠れない
  const box = Object.assign(document.createElement("div"), { className: "ask" });
  box.innerHTML = `<div>エージェントが許可を求めています：<b>${escape(ev.title ?? "")}</b></div>`;
  const answer = async (optionId) => {
    box.remove();
    await fetch(`/api/permissions/${ev.id}`, { method: "POST", body: JSON.stringify({ optionId }) });
  };
  for (const o of ev.options) {
    const b = Object.assign(document.createElement("button"), { textContent: o.name });
    b.onclick = () => answer(o.optionId);
    box.append(b);
  }
  $("permission").append(box);
}
// #endregion permission

$("apply").onclick = () => fetch("/api/reviews/apply", { method: "POST" });
$("cancel").onclick = () => fetch("/api/cancel", { method: "POST" });
$("reset").onclick = () => fetch("/api/session/new", { method: "POST" });
