// 第5章：fs/* のリクエストを、作業ディレクトリの中だけで受ける。
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { RequestError } from "@agentclientprotocol/sdk";

// #region inside
/** path が root の中（root 自身を含む）を指していなければ、エラーにする。 */
export async function assertInside(root: string, target: string): Promise<string> {
  if (!path.isAbsolute(target)) {
    throw RequestError.invalidParams({ path: target }, "path は絶対パスで渡してください");
  }
  // シンボリックリンクで外に出られないように、実際の場所で比べる
  const realRoot = await fs.realpath(root);
  const real = await fs.realpath(target).catch(() => realOfMissing(target));
  const rel = path.relative(realRoot, real);
  if (rel === ".." || rel.startsWith(".." + path.sep) || path.isAbsolute(rel)) {
    throw RequestError.invalidParams({ path: target }, "作業ディレクトリの外は読み書きできません");
  }
  return real;
}

/** まだないファイル（書き込み先）は、親のディレクトリの実際の場所にファイル名をつないで比べる。 */
async function realOfMissing(target: string): Promise<string> {
  // realpath は失敗したのに何かがあるなら、行き先のないシンボリックリンク。書くと行き先（外かもしれない）にできるので断る
  if (await fs.lstat(target).catch(() => null)) {
    throw RequestError.invalidParams({ path: target }, "行き先のないシンボリックリンクには書けません");
  }
  const parent = await fs.realpath(path.dirname(target)).catch(() => null);
  if (!parent) throw RequestError.invalidParams({ path: target }, "親のディレクトリがありません");
  return path.join(parent, path.basename(target));
}
// #endregion inside

// #region slice
/** line（1 から数える）と limit で、行を切り出す。どちらもなければ全体。 */
export function sliceLines(content: string, line?: number | null, limit?: number | null): string {
  if (line == null && limit == null) return content;
  const lines = content.split("\n");
  const start = Math.max((line ?? 1) - 1, 0);
  const end = limit == null ? lines.length : start + limit;
  return lines.slice(start, end).join("\n");
}
// #endregion slice

// #region changed
/** root の下のファイルを「パス → 更新時刻と大きさ」で控える。ターンの前と後で 1 回ずつ呼ぶ。 */
export async function snapshot(root: string): Promise<Map<string, string>> {
  const skip = new Set(["node_modules", ".git"]);
  const files = new Map<string, string>();
  const entries = await fs.readdir(root, { recursive: true, withFileTypes: true });
  for (const e of entries) {
    if (!e.isFile()) continue;
    const file = path.join(e.parentPath, e.name);
    if (path.relative(root, file).split(path.sep).some((part) => skip.has(part))) continue;
    const st = await fs.stat(file);
    files.set(file, `${st.mtimeMs}:${st.size}`);
  }
  return files;
}

/** 前と後の控えを比べ、足されたもの・変わったもの・消えたものを返す。名前の変更は「消えた」と「足された」の組になる。 */
export function compareSnapshots(before: Map<string, string>, after: Map<string, string>) {
  const added = [...after.keys()].filter((f) => !before.has(f));
  const changed = [...after.keys()].filter((f) => before.has(f) && before.get(f) !== after.get(f));
  const removed = [...before.keys()].filter((f) => !after.has(f));
  return { added: added.sort(), changed: changed.sort(), removed: removed.sort() };
}
// #endregion changed
