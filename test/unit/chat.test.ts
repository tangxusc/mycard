import { env, applyD1Migrations } from "cloudflare:test";
import { describe, it, expect, beforeAll } from "vitest";
import { chat } from "../../src/api/chat.ts";
import { SessionStore } from "../../src/store/sessions.ts";
import { sha256Hex } from "../../src/lib/hash.ts";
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

// 记录调用次数的 mock agent:用于断言限流时未真正调用模型(未计费)
function countingAgent(tokens: number): ChatAgent & { calls: number } {
  const a = {
    calls: 0,
    async run(): Promise<AgentRunResult> {
      a.calls += 1;
      return { reply: "好的", tokensUsed: tokens };
    },
  };
  return a;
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

    // 单轮消耗超过 100000 预算(TOKEN_BUDGET) → 断开
    const res = await chat(chatReq(s.id, "介绍一下"), env, mockAgent(100001));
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

  describe("IP 维度限流(每轮硬上限)", () => {
    const now = Date.now();
    // 超大预算参数:让 filler 会话堆高 token 时不触发单会话 disconnect
    const HUGE = 1_000_000_000;

    it("IP 累计 token 达上限:返回 429、ipRateLimited,且未调用模型", async () => {
      const store = new SessionStore(env.DB);
      const ip = await sha256Hex("ip-token-cap");
      // 两个 filler 把该 IP 累计 token 堆到上限 1000000(IP_TOKEN_LIMIT)
      const f1 = await store.create(now, { ipHash: ip });
      const f2 = await store.create(now, { ipHash: ip });
      await store.recordTurn(f1.id, 500000, HUGE, now);
      await store.recordTurn(f2.id, 500000, HUGE, now);
      // 新建同 IP 的 active 会话发起对话
      const target = await store.create(now, { ipHash: ip });

      const agent = countingAgent(10);
      const res = await chat(chatReq(target.id, "你好"), env, agent);
      expect(res.status).toBe(429);
      const body = (await res.json()) as {
        disconnected: boolean;
        ipRateLimited: boolean;
      };
      expect(body.disconnected).toBe(true);
      expect(body.ipRateLimited).toBe(true);
      // 限流拦截发生在运行 agent 之前:未计费
      expect(agent.calls).toBe(0);
      const after = await store.get(target.id);
      expect(after!.tokens_used).toBe(0);
    });

    it("IP 会话数达上限:返回 429", async () => {
      const store = new SessionStore(env.DB);
      const ip = await sha256Hex("ip-session-cap");
      // 默认 ipSessionLimit=100:建满 100 个(含 target 自身)
      const created = [];
      for (let i = 0; i < 99; i++) {
        created.push(store.create(now, { ipHash: ip }));
      }
      await Promise.all(created);
      const target = await store.create(now, { ipHash: ip });

      const agent = countingAgent(10);
      const res = await chat(chatReq(target.id, "你好"), env, agent);
      expect(res.status).toBe(429);
      expect(agent.calls).toBe(0);
    });

    it("同 IP 未超限:正常放行 200", async () => {
      const store = new SessionStore(env.DB);
      const ip = await sha256Hex("ip-under-limit");
      const s = await store.create(now, { ipHash: ip });
      const res = await chat(chatReq(s.id, "你好"), env, mockAgent(120));
      expect(res.status).toBe(200);
    });

    it("unknown IP 豁免:即使堆高 token 也不限流", async () => {
      const store = new SessionStore(env.DB);
      // 与 session.ts 回退值一致:CF-Connecting-IP 缺失时 ipHash = sha256Hex("unknown")
      const unknown = await sha256Hex("unknown");
      // 堆到远超上限
      const f1 = await store.create(now, { ipHash: unknown });
      const f2 = await store.create(now, { ipHash: unknown });
      const f3 = await store.create(now, { ipHash: unknown });
      await store.recordTurn(f1.id, 90000, HUGE, now);
      await store.recordTurn(f2.id, 90000, HUGE, now);
      await store.recordTurn(f3.id, 90000, HUGE, now);
      const target = await store.create(now, { ipHash: unknown });

      const res = await chat(chatReq(target.id, "你好"), env, mockAgent(50));
      // 未被限流:正常放行
      expect(res.status).toBe(200);
    });
  });
});
