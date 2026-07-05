import { env, applyD1Migrations } from "cloudflare:test";
import { describe, it, expect, beforeAll } from "vitest";
import { D1Storage } from "../../src/agent/d1_storage.ts";
import type { Msg } from "@agentscope-ai/agentscope/message";

beforeAll(async () => {
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
});

describe("D1Storage(AgentScope 记忆持久化)", () => {
  it("首次 load 无记录返回空状态", async () => {
    const s = new D1Storage(env.DB);
    const state = await s.loadAgentState({ agentId: "fresh-agent" });
    expect(state.context).toEqual([]);
    expect(state.metadata).toEqual({});
  });

  it("save 后能 load 回相同 context 与 metadata", async () => {
    const s = new D1Storage(env.DB);
    const context = [
      { role: "user", content: "hi" },
      { role: "assistant", content: "hello" },
    ] as unknown as Msg[];
    const metadata = { replyId: "r1", curIter: 2 };

    await s.saveAgentState({ agentId: "a1", context, metadata });
    const loaded = await s.loadAgentState({ agentId: "a1" });
    expect(loaded.context).toEqual(context);
    expect(loaded.metadata).toEqual(metadata);
  });

  it("同 agentId 再次 save 覆盖旧值(UPSERT)", async () => {
    const s = new D1Storage(env.DB);
    await s.saveAgentState({
      agentId: "a2",
      context: [{ role: "user", content: "v1" }] as unknown as Msg[],
      metadata: {},
    });
    await s.saveAgentState({
      agentId: "a2",
      context: [{ role: "user", content: "v2" }] as unknown as Msg[],
      metadata: { updated: true },
    });
    const loaded = await s.loadAgentState({ agentId: "a2" });
    expect(loaded.context).toHaveLength(1);
    expect((loaded.context[0] as unknown as { content: string }).content).toBe(
      "v2",
    );
    expect(loaded.metadata).toEqual({ updated: true });
  });

  it("缺省 agentId 使用 'default'", async () => {
    const s = new D1Storage(env.DB);
    await s.saveAgentState({
      context: [{ role: "user", content: "d" }] as unknown as Msg[],
      metadata: {},
    });
    const loaded = await s.loadAgentState();
    expect(loaded.context).toHaveLength(1);
  });
});
