import { describe, it, expect } from "vitest";
import { validateMessage, validateEmail } from "../../src/lib/validation.ts";

describe("validateMessage", () => {
  it("接受正常文本并去首尾空白", () => {
    const r = validateMessage("  你好  ");
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value).toBe("你好");
  });

  it("拒绝非字符串", () => {
    expect(validateMessage(123).ok).toBe(false);
    expect(validateMessage(null).ok).toBe(false);
  });

  it("拒绝空/纯空白消息", () => {
    expect(validateMessage("").ok).toBe(false);
    expect(validateMessage("   ").ok).toBe(false);
  });

  it("拒绝超长消息(>4096 字节)", () => {
    const long = "a".repeat(4097);
    expect(validateMessage(long).ok).toBe(false);
  });

  it("去除控制字符但保留换行与制表符", () => {
    const r = validateMessage("a\x00b\x07c\td\ne");
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value).toBe("abc\td\ne");
  });
});

describe("validateEmail", () => {
  it("接受合法邮箱并归一化为小写", () => {
    const r = validateEmail("  User@Example.COM ");
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value).toBe("user@example.com");
  });

  it("拒绝格式非法的邮箱", () => {
    expect(validateEmail("not-an-email").ok).toBe(false);
    expect(validateEmail("a@b").ok).toBe(false);
    expect(validateEmail("@example.com").ok).toBe(false);
  });

  it("拒绝含换行的邮箱(防邮件头注入)", () => {
    expect(validateEmail("a@b.com\r\nBcc: x@y.com").ok).toBe(false);
  });

  it("拒绝非字符串与超长输入", () => {
    expect(validateEmail(123).ok).toBe(false);
    expect(validateEmail("a".repeat(250) + "@example.com").ok).toBe(false);
  });
});
