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

  describe("getIpUsageWithin(IP 维度用量聚合)", () => {
    const DAY = 24 * 60 * 60 * 1000;
    const WINDOW = 7 * DAY;

    it("同一 IP 多会话:会话数与 token 累计正确求和", async () => {
      const store = new SessionStore(env.DB);
      // 用唯一 ipHash 隔离本用例,避免与其他用例的会话相互污染
      const ip = "ip-usage-sum";
      const now = 500 * DAY;
      const a = await store.create(now, { ipHash: ip });
      const b = await store.create(now, { ipHash: ip });
      await store.recordTurn(a.id, 300, 100000, now);
      await store.recordTurn(b.id, 700, 100000, now);

      const usage = await store.getIpUsageWithin(ip, WINDOW, now + DAY);
      expect(usage.sessions).toBe(2);
      expect(usage.tokens).toBe(1000);
    });

    it("时间窗边界:恰好 now-windowMs 计入,更早一毫秒排除", async () => {
      const store = new SessionStore(env.DB);
      const ip = "ip-usage-boundary";
      const now = 600 * DAY;
      // 边界内:created_at 恰为 now-WINDOW(>= 判定应计入)
      const inWin = await store.create(now - WINDOW, { ipHash: ip });
      await store.recordTurn(inWin.id, 100, 100000, now);
      // 边界外:再早 1ms
      const outWin = await store.create(now - WINDOW - 1, { ipHash: ip });
      await store.recordTurn(outWin.id, 999, 100000, now);

      const usage = await store.getIpUsageWithin(ip, WINDOW, now);
      expect(usage.sessions).toBe(1);
      expect(usage.tokens).toBe(100);
    });

    it("不同 IP 相互隔离,互不计入", async () => {
      const store = new SessionStore(env.DB);
      const now = 700 * DAY;
      const x = await store.create(now, { ipHash: "ip-x" });
      await store.recordTurn(x.id, 500, 100000, now);
      await store.create(now, { ipHash: "ip-y" });

      const usage = await store.getIpUsageWithin("ip-x", WINDOW, now);
      expect(usage.sessions).toBe(1);
      expect(usage.tokens).toBe(500);
    });

    it("未知 IP 无记录时返回 {0, 0}(COALESCE 兜底)", async () => {
      const store = new SessionStore(env.DB);
      const usage = await store.getIpUsageWithin(
        "ip-never-seen",
        WINDOW,
        800 * DAY,
      );
      expect(usage.sessions).toBe(0);
      expect(usage.tokens).toBe(0);
    });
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
