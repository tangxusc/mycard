import { env, applyD1Migrations } from "cloudflare:test";
import { describe, it, expect, beforeAll } from "vitest";
import { chat } from "../../src/api/chat.ts";
import { SessionStore } from "../../src/store/sessions.ts";
import type { ChatAgent, AgentRunResult } from "../../src/agent/types.ts";

beforeAll(async () => {
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
});

// 固定 token 消耗的 mock agent,避免真实调用 DeepSeek
function mockAgent(tokens: number, reply = "好的"): ChatAgent {
  return {
    async run(): Promise<AgentRunResult> {
      return { reply, tokensUsed: tokens };
    },
  };
}

// 构造带 body 的 POST 请求
function chatReq(sessionId: string, message: unknown): Request {
  return new Request("https://example.com/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sessionId, message }),
  });
}

describe("chat 处理器", () => {
  it("正常一轮:返回回复并累加 token", async () => {
    const store = new SessionStore(env.DB);
    const s = await store.create(Date.now());

    const res = await chat(chatReq(s.id, "你好"), env, mockAgent(120));
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      reply: string;
      tokensUsed: number;
      disconnected: boolean;
    };
    expect(body.reply).toBe("好的");
    expect(body.tokensUsed).toBe(120);
    expect(body.disconnected).toBe(false);
  });

  it("超出预算:本轮返回但标记 disconnected,后续请求 409", async () => {
    const store = new SessionStore(env.DB);
    const s = await store.create(Date.now());

    // 单轮消耗超过 10000 预算 → 断开
    const res = await chat(chatReq(s.id, "介绍一下"), env, mockAgent(10001));
    const body = (await res.json()) as { disconnected: boolean };
    expect(res.status).toBe(200);
    expect(body.disconnected).toBe(true);

    // 断开后再次请求 → 409
    const res2 = await chat(chatReq(s.id, "还在吗"), env, mockAgent(10));
    expect(res2.status).toBe(409);
    const body2 = (await res2.json()) as { disconnected: boolean };
    expect(body2.disconnected).toBe(true);
  });

  it("会话不存在返回 404", async () => {
    const res = await chat(
      chatReq("no-such-session", "hi"),
      env,
      mockAgent(10),
    );
    expect(res.status).toBe(404);
  });

  it("非法输入返回 400,且不计费", async () => {
    const store = new SessionStore(env.DB);
    const s = await store.create(Date.now());

    const res = await chat(chatReq(s.id, ""), env, mockAgent(50));
    expect(res.status).toBe(400);

    // token 未被累加
    const after = await store.get(s.id);
    expect(after!.tokens_used).toBe(0);
  });

  it("缺少会话标识返回 400", async () => {
    const req = new Request("https://example.com/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "hi" }),
    });
    const res = await chat(req, env, mockAgent(10));
    expect(res.status).toBe(400);
  });

  it("agent 抛错返回 502,且不计费", async () => {
    const store = new SessionStore(env.DB);
    const s = await store.create(Date.now());
    const errorAgent: ChatAgent = {
      async run(): Promise<AgentRunResult> {
        throw new Error("deepseek down");
      },
    };
    const res = await chat(chatReq(s.id, "你好"), env, errorAgent);
    expect(res.status).toBe(502);
    const after = await store.get(s.id);
    expect(after!.tokens_used).toBe(0);
  });
});
