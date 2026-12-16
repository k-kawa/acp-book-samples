// 第7章：ACP のエージェントとつなぎ、届いたことを SSE で画面に流す。
import * as path from "node:path";
import { randomUUID } from "node:crypto";
import * as acp from "@agentclientprotocol/sdk";
import { startAgent } from "../src/agent.js";

export type Broadcast = (event: Record<string, unknown>) => void;

type Pending = { resolve: (optionId: string | null) => void; sessionId: string };

export class AgentBridge {
  private child!: ReturnType<typeof startAgent>["child"];
  private connection!: acp.ClientConnection;
  private sessionId: string | null = null;
  private queue: Promise<unknown> = Promise.resolve(); // 1 つのセッションに、プロンプトを 1 つずつ
  private pending = new Map<string, Pending>(); // 画面の答えを待っている許可の確認
  private text = ""; // 今のターンでエージェントが書いた文

  constructor(private root: string, private broadcast: Broadcast) {}

  async start() {
    const { child, stream } = startAgent();
    this.child = child;
    // #region updates
    const app = acp
      .client({ name: "pdf-review" })
      .onNotification("session/update", ({ params }) => {
        const u = params.update;
        if (u.sessionUpdate === "agent_message_chunk" && u.content.type === "text") {
          this.text += u.content.text;
          this.broadcast({ type: "agent_chunk", text: u.content.text });
        } else if (u.sessionUpdate === "tool_call" || u.sessionUpdate === "tool_call_update") {
          this.broadcast({
            type: "agent_progress",
            toolCallId: u.toolCallId,
            kind: u.kind,
            title: u.title,
            status: u.status,
          });
        }
      })
      // #endregion updates
      .onRequest("session/request_permission", ({ params }) => this.decide(params));
    this.connection = app.connect(stream);
    await this.connection.agent.request("initialize", {
      protocolVersion: acp.PROTOCOL_VERSION,
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
      clientInfo: { name: "pdf-review", version: "0.1.0" },
    });
  }

  // #region policy
  /** 原稿のディレクトリの中を読む・直すだけなら、聞かずに許す。ほかは画面で聞く。 */
  private async decide(params: acp.RequestPermissionRequest): Promise<acp.RequestPermissionResponse> {
    const { toolCall, options } = params;
    const allowOnce = options.find((o) => o.kind === "allow_once");
    const inside = (toolCall.locations ?? []).every((l) => !path.relative(this.root, l.path).startsWith(".."));
    const harmless = toolCall.kind === "read" || toolCall.kind === "edit" || toolCall.kind === "search";
    if (allowOnce && harmless && toolCall.locations?.length && inside) {
      return { outcome: { outcome: "selected", optionId: allowOnce.optionId } };
    }
    const id = randomUUID();
    this.broadcast({ type: "permission", id, title: toolCall.title, kind: toolCall.kind, options });
    const optionId = await new Promise<string | null>((resolve) =>
      this.pending.set(id, { resolve, sessionId: params.sessionId }),
    );
    this.pending.delete(id);
    return optionId
      ? { outcome: { outcome: "selected", optionId } }
      : { outcome: { outcome: "cancelled" } };
  }

  /** 画面から届いた答え。optionId が null なら取り消し。 */
  answer(id: string, optionId: string | null) {
    this.pending.get(id)?.resolve(optionId);
  }
  // #endregion policy

  // #region prompt
  /** プロンプトを送り、ターンが終わるまで待つ。前のプロンプトが終わるまでは送らない。 */
  prompt(text: string): Promise<{ stopReason: acp.StopReason; text: string }> {
    const run = async () => {
      if (!this.sessionId) await this.newSession();
      this.text = "";
      this.broadcast({ type: "turn_started" });
      const result = await this.connection.agent.request("session/prompt", {
        sessionId: this.sessionId!,
        prompt: [{ type: "text", text }],
      });
      this.broadcast({ type: "turn_ended", stopReason: result.stopReason });
      return { stopReason: result.stopReason, text: this.text };
    };
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => {});
    return next;
  }
  // #endregion prompt

  // #region cancel
  async cancel() {
    if (!this.sessionId) return;
    // 答えを待っている許可の確認は、クライアントが cancelled で返す（仕様で決まっている）
    for (const [, p] of this.pending) p.resolve(null);
    await this.connection.agent.notify("session/cancel", { sessionId: this.sessionId });
  }
  // #endregion cancel

  /** 記憶を消して、次のプロンプトから新しいセッションにする。 */
  async newSession() {
    const session = await this.connection.agent.request("session/new", { cwd: this.root, mcpServers: [] });
    this.sessionId = session.sessionId;
    // 試験用：PDF_REVIEW_MODE=default などで、エージェントのモードを切り替える（モードの名前はエージェントごとに違う）
    const mode = process.env.PDF_REVIEW_MODE;
    if (mode && session.modes?.availableModes.some((m) => m.id === mode)) {
      await this.connection.agent.request("session/set_mode", { sessionId: session.sessionId, modeId: mode });
    }
    this.broadcast({ type: "session", sessionId: session.sessionId });
  }

  // #region stop
  stop() {
    this.connection?.close();
    this.child.kill(); // 子プロセスを残さない
  }
  // #endregion stop
}
