import { env, applyD1Migrations } from "cloudflare:test";
import { describe, it, expect, beforeAll } from "vitest";
import { SessionStore } from "../../src/store/sessions.ts";
import { EmailLogStore } from "../../src/store/email_log.ts";

// 所有 store 测试共享:先把 migrations/ 应用到 miniflare 本地 D1
beforeAll(async () => {
  // MIGRATIONS 由 wrangler.jsonc 的 migrations_dir 经绑定注入;类型见 test/env.d.ts
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
});

describe("SessionStore", () => {
  it("create 后可 get 到,初始 token 为 0、状态 active", async () => {
    const store = new SessionStore(env.DB);
    const now = 1_000_000;
    const created = await store.create(now, { ipHash: "h1", userAgent: "ua" });
    expect(created.tokens_used).toBe(0);
    expect(created.status).toBe("active");

    const got = await store.get(created.id);
    expect(got).not.toBeNull();
    expect(got!.id).toBe(created.id);
    expect(got!.ip_hash).toBe("h1");
  });

  it("recordTurn 累加 token 与轮数,未达预算保持 active", async () => {
    const store = new SessionStore(env.DB);
    const s = await store.create(2_000_000);
    const updated = await store.recordTurn(s.id, 300, 10000, 2_000_100);
    expect(updated!.tokens_used).toBe(300);
    expect(updated!.turns).toBe(1);
    expect(updated!.status).toBe("active");
  });

  it("累加达到预算时强制断开(status=disconnected)", async () => {
    const store = new SessionStore(env.DB);
    const s = await store.create(3_000_000);
    await store.recordTurn(s.id, 9000, 10000, 3_000_100);
    const after = await store.recordTurn(s.id, 1500, 10000, 3_000_200);
    expect(after!.tokens_used).toBe(10500);
    expect(after!.status).toBe("disconnected");

    // 断开后 getActive 返回 null
    const active = await store.getActive(s.id);
    expect(active).toBeNull();
  });

  it("负增量被规整为 0,不破坏累加值", async () => {
    const store = new SessionStore(env.DB);
    const s = await store.create(4_000_000);
    const updated = await store.recordTurn(s.id, -50, 10000, 4_000_100);
    expect(updated!.tokens_used).toBe(0);
    expect(updated!.turns).toBe(1);
  });

  it("get 不存在的会话返回 null", async () => {
    const store = new SessionStore(env.DB);
    expect(await store.get("no-such-id")).toBeNull();
  });
});

describe("EmailLogStore", () => {
  const DAY = 24 * 60 * 60 * 1000;
  const WINDOW = 7 * DAY;

  it("窗口内有 sent 记录则 hasSentWithin 为 true", async () => {
    const store = new EmailLogStore(env.DB);
    const now = 100 * DAY;
    await store.insert(
      { email: "a@example.com", status: "sent", providerId: "p1" },
      now,
    );
    expect(await store.hasSentWithin("a@example.com", WINDOW, now + DAY)).toBe(
      true,
    );
  });

  it("超出窗口后不再计入限频", async () => {
    const store = new EmailLogStore(env.DB);
    const now = 200 * DAY;
    await store.insert({ email: "b@example.com", status: "sent" }, now);
    // 8 天后已超出 7 天窗口
    expect(
      await store.hasSentWithin("b@example.com", WINDOW, now + 8 * DAY),
    ).toBe(false);
  });

  it("failed/rate_limited 记录不占用限频额度", async () => {
    const store = new EmailLogStore(env.DB);
    const now = 300 * DAY;
    await store.insert({ email: "c@example.com", status: "failed" }, now);
    await store.insert({ email: "c@example.com", status: "rate_limited" }, now);
    expect(await store.hasSentWithin("c@example.com", WINDOW, now)).toBe(false);
  });
});
