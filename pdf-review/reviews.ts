// 第7章：レビューのコメントを reviews.jsonl に追記して残す。PDF とは切り離して持つ。
import * as fs from "node:fs/promises";
import { randomUUID } from "node:crypto";

// #region review
export type Review = {
  id: string;
  pdfVersion: number; // コメントを書いたときの PDF の版
  page: number;
  selectedText: string; // PDF で選んだ文。エージェントはこれで原稿の場所を探す
  comment: string;
  status: "open" | "resolved";
  reply?: string; // エージェントの返事
};

// 1 行に 1 つの出来事。書き換えずに足していき、読むときに畳む
type Event =
  | { type: "created"; review: Review }
  | { type: "resolved"; id: string; reply: string };
// #endregion review

export class ReviewStore {
  constructor(private file: string) {}

  private async append(event: Event) {
    await fs.appendFile(this.file, JSON.stringify(event) + "\n");
  }

  // #region fold
  async list(): Promise<Review[]> {
    const text = await fs.readFile(this.file, "utf8").catch(() => "");
    const reviews = new Map<string, Review>();
    for (const line of text.split("\n").filter(Boolean)) {
      const e = JSON.parse(line) as Event;
      if (e.type === "created") reviews.set(e.review.id, e.review);
      else {
        const r = reviews.get(e.id);
        if (r) Object.assign(r, { status: "resolved", reply: e.reply });
      }
    }
    return [...reviews.values()];
  }
  // #endregion fold

  async add(input: Omit<Review, "id" | "status">): Promise<Review> {
    const review: Review = { ...input, id: `rev_${randomUUID().slice(0, 8)}`, status: "open" };
    await this.append({ type: "created", review });
    return review;
  }

  async resolve(id: string, reply: string) {
    await this.append({ type: "resolved", id, reply });
  }
}
