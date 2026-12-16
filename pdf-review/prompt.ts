// 第7章：開いているコメントを束ねてプロンプトにし、エージェントの返事からコメントごとの報告を取り出す。
import type { Review } from "./reviews.js";

// #region prompt
export function buildPrompt(open: Review[], buildCommand: string): string {
  const items = open
    .map((r) => `- [${r.id}]（p.${r.page}）\n  対象の文：「${r.selectedText}」\n  直してほしいこと：${r.comment}`)
    .join("\n");
  return `PDF のレビューのコメントに従って原稿を直し、直したら \`${buildCommand}\` で PDF を組み直してください。
組み直しに失敗したら、エラーを読んで直すのは 2 回までにし、それでも通らなければ原因を書いて終えてください。

${items}

最後に、コメントごとにどう直したかを、次の形の JSON だけを入れたコードブロックで返してください。
直さなかったコメントは、理由を reply に書き、done を false にしてください。
\`\`\`json
{"replies":[{"id":"rev_xxxx","done":true,"reply":"どう直したか"}]}
\`\`\``;
}
// #endregion prompt

// #region replies
export type Reply = { id: string; done: boolean; reply: string };

/** 返事の文から、最後の ```json のブロックを取り出して読む。読めなければ空。 */
export function parseReplies(text: string): Reply[] {
  const blocks = [...text.matchAll(/```json\s*\n([\s\S]*?)```/g)];
  const last = blocks.at(-1);
  if (!last) return [];
  try {
    const data = JSON.parse(last[1]);
    if (!Array.isArray(data.replies)) return [];
    // 形の合わない要素は捨てる。捨てられたコメントは open のまま残る
    return data.replies.filter(
      (r: Partial<Reply> | null) => typeof r?.id === "string" && typeof r.done === "boolean" && typeof r.reply === "string",
    );
  } catch {
    return [];
  }
}
// #endregion replies
