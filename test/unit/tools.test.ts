import { env, applyD1Migrations } from "cloudflare:test";
import { describe, it, expect, beforeAll, vi, afterEach } from "vitest";
import { readResumeTool } from "../../src/agent/tools/read_resume.ts";
import { sendResumeTool } from "../../src/agent/tools/send_resume.ts";
import { EmailLogStore } from "../../src/store/email_log.ts";

beforeAll(async () => {
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
});

afterEach(() => {
  vi.restoreAllMocks();
});

// 拦截 Resend 调用,按脚本返回成功/失败
function stubResend(response: { ok: boolean; status?: number; id?: string }) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      if (!response.ok) {
        return new Response("err", { status: response.status ?? 500 });
      }
      return new Response(JSON.stringify({ id: response.id ?? "msg_1" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }),
  );
}

describe("read_resume 工具", () => {
  it("返回简历正文", () => {
    const tool = readResumeTool();
    expect(tool.name).toBe("read_resume");
    const out = tool.call!({});
    expect(String(out)).toContain("简历");
  });
});

describe("send_resume 工具", () => {
  it("合法邮箱首次发送成功,并写入 sent 日志", async () => {
    stubResend({ ok: true, id: "msg_abc" });
    const tool = sendResumeTool(env, "sess-1");
    const out = await tool.call!({ email: "Visitor@Example.com" });
    expect(String(out)).toContain("已将简历发送");

    // 归一化为小写后写入 sent
    const log = new EmailLogStore(env.DB);
    const sent = await log.hasSentWithin(
      "visitor@example.com",
      7 * 24 * 3600 * 1000,
      Date.now(),
    );
    expect(sent).toBe(true);
  });

  it("同邮箱 7 天内二次发送被限频,不再调用 Resend", async () => {
    // 第一次成功
    stubResend({ ok: true, id: "msg_1" });
    const tool = sendResumeTool(env, "sess-2");
    await tool.call!({ email: "repeat@example.com" });

    // 第二次:stub 计数归零后不应被调用
    const fetchSpy = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchSpy);
    const out = await tool.call!({ email: "repeat@example.com" });
    expect(String(out)).toContain("无法重复发送");
    // 被限频时不应触发发送请求
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("非法邮箱被拒绝且不发送、不写 sent", async () => {
    const fetchSpy = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchSpy);
    const tool = sendResumeTool(env, "sess-3");
    const out = await tool.call!({ email: "not-an-email" });
    expect(String(out)).toContain("不合法");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("Resend 失败时返回失败提示并写 failed 日志", async () => {
    stubResend({ ok: false, status: 429 });
    const tool = sendResumeTool(env, "sess-4");
    const out = await tool.call!({ email: "fail@example.com" });
    expect(String(out)).toContain("发送失败");

    // 失败不占用限频额度
    const log = new EmailLogStore(env.DB);
    const sent = await log.hasSentWithin(
      "fail@example.com",
      7 * 24 * 3600 * 1000,
      Date.now(),
    );
    expect(sent).toBe(false);
  });
});
