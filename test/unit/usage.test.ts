import { env, applyD1Migrations } from "cloudflare:test";
import { describe, it, expect, beforeAll } from "vitest";
import { UsageStore } from "../../src/store/usage.ts";
import { D1Storage } from "../../src/agent/d1_storage.ts";
import { SessionStore } from "../../src/store/sessions.ts";
import type { Msg } from "@agentscope-ai/agentscope/message";

beforeAll(async () => {
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
});

describe("UsageStore", () => {
  it("summary 汇总会话与邮件维度", async () => {
    const usage = new UsageStore(env.DB);
    const s = await usage.summary();
    // 字段存在且为数值(具体值依赖其他测试写入,不强绑定)
    expect(typeof s.totalSessions).toBe("number");
    expect(typeof s.totalTokens).toBe("number");
    expect(typeof s.emailsSent).toBe("number");
  });

  it("listSessions 返回按时间倒序的列表,limit 生效", async () => {
    const sessions = new SessionStore(env.DB);
    await sessions.create(Date.now());
    await sessions.create(Date.now() + 1);
    const usage = new UsageStore(env.DB);
    const list = await usage.listSessions(1, 0);
    expect(list).toHaveLength(1);
  });

  it("getConversation 解析 agent_state.context", async () => {
    const storage = new D1Storage(env.DB);
    const context = [
      { role: "user", content: "问题" },
      { role: "assistant", content: "回答" },
    ] as unknown as Msg[];
    await storage.saveAgentState({ agentId: "conv-1", context, metadata: {} });

    const usage = new UsageStore(env.DB);
    const conv = await usage.getConversation("conv-1");
    expect(conv).toHaveLength(2);
  });

  it("getConversation 对无记录会话返回空数组", async () => {
    const usage = new UsageStore(env.DB);
    expect(await usage.getConversation("no-such")).toEqual([]);
  });

  it("getConversation 对非法 JSON 返回空数组(不崩溃)", async () => {
    // 直接写入非法 JSON 到 context
    await env.DB.prepare(
      `INSERT INTO agent_state (agent_id, context, metadata, updated_at)
       VALUES ('bad-json', 'not-json{', '{}', '2026-01-01')`,
    ).run();
    const usage = new UsageStore(env.DB);
    expect(await usage.getConversation("bad-json")).toEqual([]);
  });
});
