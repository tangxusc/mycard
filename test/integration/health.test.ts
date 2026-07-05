import { SELF } from "cloudflare:test";
import { describe, it, expect } from "vitest";

// 健康检查端点的集成测试:通过 SELF.fetch 打真实 Worker 入口
describe("GET /api/health", () => {
  it("返回 200 与 ok 状态", async () => {
    const res = await SELF.fetch("https://example.com/api/health");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ status: "ok", service: "mycard" });
  });

  it("未知 /api 路径返回 404", async () => {
    const res = await SELF.fetch("https://example.com/api/nope");
    expect(res.status).toBe(404);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe("not_found");
  });

  it("方法不匹配返回 405", async () => {
    const res = await SELF.fetch("https://example.com/api/health", {
      method: "POST",
    });
    expect(res.status).toBe(405);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe("method_not_allowed");
  });

  it("非 API 路径返回静态资源", async () => {
    const res = await SELF.fetch("https://example.com/");
    expect(res.status).toBe(200);
    const text = await res.text();
    // 断言命中打包的终端页面(index.html)
    expect(text).toContain('<div id="terminal"');
    expect(text).toContain("/terminal.js");
  });
});
