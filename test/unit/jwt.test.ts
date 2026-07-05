import { describe, it, expect } from "vitest";
import {
  signJwt,
  verifyJwt,
  constantTimeEqual,
} from "../../src/lib/jwt.ts";

describe("JWT (HMAC-SHA256)", () => {
  const secret = "test-secret-key";

  it("签发的 token 能被同密钥校验通过", async () => {
    const nowSec = 1_000_000;
    const token = await signJwt(
      { sub: "admin", exp: nowSec + 3600, jti: "j1" },
      secret,
    );
    const payload = await verifyJwt(token, secret, nowSec);
    expect(payload).not.toBeNull();
    expect(payload!.sub).toBe("admin");
    expect(payload!.jti).toBe("j1");
  });

  it("过期 token 校验失败", async () => {
    const token = await signJwt(
      { sub: "admin", exp: 1000, jti: "j2" },
      secret,
    );
    // 当前时间晚于 exp
    expect(await verifyJwt(token, secret, 2000)).toBeNull();
  });

  it("错误密钥校验失败", async () => {
    const token = await signJwt(
      { sub: "admin", exp: 1_000_000 + 3600, jti: "j3" },
      secret,
    );
    expect(await verifyJwt(token, "wrong-secret", 1_000_000)).toBeNull();
  });

  it("被篡改的 token 校验失败", async () => {
    const token = await signJwt(
      { sub: "admin", exp: 1_000_000 + 3600, jti: "j4" },
      secret,
    );
    const tampered = token.slice(0, -3) + "xxx";
    expect(await verifyJwt(tampered, secret, 1_000_000)).toBeNull();
  });

  it("格式非法的 token 返回 null", async () => {
    expect(await verifyJwt("not.a.jwt.token", secret, 1)).toBeNull();
    expect(await verifyJwt("onlyonepart", secret, 1)).toBeNull();
  });
});

describe("constantTimeEqual", () => {
  it("相同字符串返回 true", () => {
    expect(constantTimeEqual("abc123", "abc123")).toBe(true);
  });
  it("不同字符串返回 false", () => {
    expect(constantTimeEqual("abc123", "abc124")).toBe(false);
    expect(constantTimeEqual("abc", "abcd")).toBe(false);
  });
});
