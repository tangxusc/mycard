import { SELF, env, applyD1Migrations } from "cloudflare:test";
import { describe, it, expect, beforeAll } from "vitest";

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
    expect(body.tokenBudget).toBe(10000);
    expect(body.welcome).toContain("欢迎");
    // 下发了 httpOnly 会话 cookie
    const setCookie = res.headers.get("Set-Cookie") ?? "";
    expect(setCookie).toContain("sid=");
    expect(setCookie).toContain("HttpOnly");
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
