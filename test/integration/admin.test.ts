import { SELF, env, applyD1Migrations } from "cloudflare:test";
import { describe, it, expect, beforeAll } from "vitest";

beforeAll(async () => {
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
});

// 从 Set-Cookie 提取 admin_token,用于后续带认证请求
function extractCookie(res: Response): string {
  const sc = res.headers.get("Set-Cookie") ?? "";
  const m = sc.match(/admin_token=[^;]*/);
  return m ? m[0] : "";
}

describe("admin 鉴权与后台", () => {
  it("未登录访问 /api/admin/stats 返回 401", async () => {
    const res = await SELF.fetch("https://example.com/api/admin/stats");
    expect(res.status).toBe(401);
  });

  it("错误密码登录返回 401", async () => {
    const res = await SELF.fetch("https://example.com/api/admin/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "wrong-password" }),
    });
    expect(res.status).toBe(401);
  });

  it("正确密码登录后可访问 stats、sessions,登出后再访问 401", async () => {
    // 用 .dev.vars 中的 ADMIN_PASSWORD(placeholder)
    const login = await SELF.fetch("https://example.com/api/admin/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: env.ADMIN_PASSWORD }),
    });
    expect(login.status).toBe(200);
    const cookie = extractCookie(login);
    expect(cookie).toContain("admin_token=");

    // 带 cookie 访问统计
    const stats = await SELF.fetch("https://example.com/api/admin/stats", {
      headers: { Cookie: cookie },
    });
    expect(stats.status).toBe(200);
    const body = (await stats.json()) as { totalSessions: number };
    expect(typeof body.totalSessions).toBe("number");

    // 会话列表
    const sessions = await SELF.fetch(
      "https://example.com/api/admin/sessions",
      { headers: { Cookie: cookie } },
    );
    expect(sessions.status).toBe(200);
    const sbody = (await sessions.json()) as { sessions: unknown[] };
    expect(Array.isArray(sbody.sessions)).toBe(true);

    // 会话详情:先建一个会话并写入记忆,再查询其对话
    const created = await SELF.fetch("https://example.com/api/session", {
      method: "POST",
    });
    const { sessionId } = (await created.json()) as { sessionId: string };
    await env.DB.prepare(
      `INSERT INTO agent_state (agent_id, context, metadata, updated_at)
       VALUES (?1, ?2, '{}', '2026-01-01')`,
    )
      .bind(
        sessionId,
        JSON.stringify([{ role: "user", content: "hi" }]),
      )
      .run();
    const detail = await SELF.fetch(
      `https://example.com/api/admin/sessions/${sessionId}`,
      { headers: { Cookie: cookie } },
    );
    expect(detail.status).toBe(200);
    const dbody = (await detail.json()) as { conversation: unknown[] };
    expect(dbody.conversation).toHaveLength(1);

    // 登出后 token 进黑名单,再访问 401
    const logout = await SELF.fetch("https://example.com/api/admin/logout", {
      method: "POST",
      headers: { Cookie: cookie },
    });
    expect(logout.status).toBe(200);

    const afterLogout = await SELF.fetch(
      "https://example.com/api/admin/stats",
      { headers: { Cookie: cookie } },
    );
    expect(afterLogout.status).toBe(401);
  });
});
