import { SELF, env, applyD1Migrations } from "cloudflare:test";
import { describe, it, expect, beforeAll } from "vitest";
import { SessionStore } from "../../src/store/sessions.ts";
import { sha256Hex } from "../../src/lib/hash.ts";

// 应用迁移,保证 sessions 表存在
beforeAll(async () => {
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
});

describe("POST /api/session", () => {
  it("创建会话:返回 201、sessionId、tokenBudget、welcome,并下发 cookie", async () => {
    const res = await SELF.fetch("https://example.com/api/session", {
      method: "POST",
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as {
      sessionId: string;
      tokenBudget: number;
      welcome: string;
    };
    expect(body.sessionId).toMatch(/[0-9a-f-]{36}/);
    expect(body.tokenBudget).toBe(100000);
    expect(body.welcome).toContain("欢迎");
    // 下发了 httpOnly 会话 cookie
    const setCookie = res.headers.get("Set-Cookie") ?? "";
    expect(setCookie).toContain("sid=");
    expect(setCookie).toContain("HttpOnly");
  });
});

describe("POST /api/session:IP 维度限流(创建期硬上限)", () => {
  // 预插 filler 会话以逼近上限,再走全链路验证 createSession 的拦截。
  // 直接用 store 预置数据,避免真实发起 100 次 HTTP 请求。
  const store = new SessionStore(env.DB);
  const now = Date.now();

  // 带 CF-Connecting-IP 头创建会话
  function createWithIp(ip: string): Promise<Response> {
    return SELF.fetch("https://example.com/api/session", {
      method: "POST",
      headers: { "CF-Connecting-IP": ip },
    });
  }

  it("同 IP 会话数达上限后新建返回 429;边界前一个仍 201", async () => {
    const ip = "10.0.0.1";
    const ipHash = await sha256Hex(ip);
    // 默认 ipSessionLimit=100:预置 99 个,使下一个 HTTP 创建成为第 100 个(应放行)
    const fillers = [];
    for (let i = 0; i < 99; i++) {
      fillers.push(store.create(now, { ipHash }));
    }
    await Promise.all(fillers);

    // 第 100 个:恰好达标前,仍应 201(count=99 < 100)
    const boundary = await createWithIp(ip);
    expect(boundary.status).toBe(201);

    // 此时窗内已有 100 个,第 101 个应被拒
    const rejected = await createWithIp(ip);
    expect(rejected.status).toBe(429);
    const body = (await rejected.json()) as { error: string };
    expect(body.error).toBe("ip_rate_limited");
  });

  it("同 IP 累计 token 达上限后新建返回 429", async () => {
    const ip = "10.0.0.2";
    const ipHash = await sha256Hex(ip);
    // 两个会话把累计 token 堆到上限 1000000(IP_TOKEN_LIMIT,用超大预算避免单会话断开)
    const a = await store.create(now, { ipHash });
    const b = await store.create(now, { ipHash });
    await store.recordTurn(a.id, 600000, 1_000_000_000, now);
    await store.recordTurn(b.id, 400000, 1_000_000_000, now);

    const rejected = await createWithIp(ip);
    expect(rejected.status).toBe(429);
  });

  it("不同 IP 相互独立:一个 IP 打满不影响另一个", async () => {
    const busy = "10.0.0.3";
    const busyHash = await sha256Hex(busy);
    const fillers = [];
    for (let i = 0; i < 100; i++) {
      fillers.push(store.create(now, { ipHash: busyHash }));
    }
    await Promise.all(fillers);

    // busy IP 已满 → 429
    expect((await createWithIp(busy)).status).toBe(429);
    // 全新 IP 不受影响 → 201
    expect((await createWithIp("10.0.0.4")).status).toBe(201);
  });

  it("缺少 CF-Connecting-IP(unknown)不触发限流", async () => {
    // 不带 IP 头,连建多个都应 201(unknown 豁免)
    for (let i = 0; i < 3; i++) {
      const res = await SELF.fetch("https://example.com/api/session", {
        method: "POST",
      });
      expect(res.status).toBe(201);
    }
  });
});

describe("GET /api/session/status", () => {
  it("用查询参数查询新建会话状态", async () => {
    // 先建会话拿到 id
    const created = await SELF.fetch("https://example.com/api/session", {
      method: "POST",
    });
    const { sessionId } = (await created.json()) as { sessionId: string };

    const res = await SELF.fetch(
      `https://example.com/api/session/status?session=${sessionId}`,
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      tokensUsed: number;
      disconnected: boolean;
    };
    expect(body.tokensUsed).toBe(0);
    expect(body.disconnected).toBe(false);
  });

  it("缺少会话标识返回 400", async () => {
    const res = await SELF.fetch("https://example.com/api/session/status");
    expect(res.status).toBe(400);
  });

  it("不存在的会话返回 404", async () => {
    const res = await SELF.fetch(
      "https://example.com/api/session/status?session=deadbeef-0000-0000-0000-000000000000",
    );
    expect(res.status).toBe(404);
  });
});

describe("GET /api/welcome", () => {
  it("返回欢迎词", async () => {
    const res = await SELF.fetch("https://example.com/api/welcome");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { welcome: string };
    expect(body.welcome).toContain("AI 名片");
  });
});
