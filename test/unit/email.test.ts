import { env } from "cloudflare:test";
import { describe, it, expect, vi, afterEach } from "vitest";
import { sendEmail } from "../../src/services/email.ts";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("sendEmail(Resend 封装)", () => {
  it("成功返回 providerId", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ id: "msg_x" }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }),
      ),
    );
    const r = await sendEmail(env, "a@example.com", "主题", "正文");
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.providerId).toBe("msg_x");
  });

  it("HTTP 非 2xx 返回失败并带状态码原因", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("forbidden", { status: 403 })),
    );
    const r = await sendEmail(env, "a@example.com", "主题", "正文");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("resend_http_403");
  });

  it("响应缺少 id 视为失败", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({}), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }),
      ),
    );
    const r = await sendEmail(env, "a@example.com", "主题", "正文");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("resend_no_id");
  });

  it("网络异常被捕获,返回 network_error", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("network down");
      }),
    );
    const r = await sendEmail(env, "a@example.com", "主题", "正文");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("resend_network_error");
  });
});
