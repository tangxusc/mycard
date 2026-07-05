import { MAX_MESSAGE_BYTES } from "../config.ts";

// 用于校验消息字节长度的编码器(UTF-8)
const encoder = new TextEncoder();

/**
 * 校验并清洗用户对话输入。
 * @param raw 原始输入(可能为任意类型,来自 JSON body)
 * @returns 校验通过返回清洗后的字符串;否则返回错误原因
 */
export function validateMessage(
  raw: unknown,
): { ok: true; value: string } | { ok: false; reason: string } {
  if (typeof raw !== "string") {
    return { ok: false, reason: "message 必须为字符串" };
  }
  // 去除首尾空白;拒绝空消息
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { ok: false, reason: "message 不能为空" };
  }
  // 按 UTF-8 字节数限制,防超长 prompt 滥用
  if (encoder.encode(trimmed).length > MAX_MESSAGE_BYTES) {
    return { ok: false, reason: "message 超过长度上限" };
  }
  // 去除控制字符(防终端注入与异常字符)
  const cleaned = stripControlChars(trimmed);
  return { ok: true, value: cleaned };
}

// 邮箱校验:RFC 简化正则,要求单个地址、无空白、含单个 @
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * 校验并归一化邮箱地址。
 * @param raw 原始邮箱输入
 * @returns 合法返回归一化(小写、去空白)后的邮箱;否则返回错误原因
 */
export function validateEmail(
  raw: unknown,
): { ok: true; value: string } | { ok: false; reason: string } {
  if (typeof raw !== "string") {
    return { ok: false, reason: "email 必须为字符串" };
  }
  // 在 trim 之前检查换行:防邮件头注入。
  // trim 会移除首尾 CR/LF,若放到 trim 后检查,首尾注入的换行会被掩盖而漏判。
  if (/[\r\n]/.test(raw)) {
    return { ok: false, reason: "email 含非法字符" };
  }
  const normalized = raw.trim().toLowerCase();
  // 长度上限防滥用(RFC 5321 本地部分+域名总长上限 254)
  if (normalized.length === 0 || normalized.length > 254) {
    return { ok: false, reason: "email 长度非法" };
  }
  if (!EMAIL_RE.test(normalized)) {
    return { ok: false, reason: "email 格式非法" };
  }
  return { ok: true, value: normalized };
}

/**
 * 去除控制字符(保留 \t \n \r)。
 * @param s 输入字符串
 * @returns 清洗后的字符串
 */
function stripControlChars(s: string): string {
  // 移除 C0(除 \t=09 \n=0A \r=0D)与 DEL/C1 控制字符。
  // 用 RegExp 字符串构造,避免源码内嵌入字面控制字符。
  // 区间:\x00-\x08 \x0B \x0C \x0E-\x1F \x7F-\x9F
  const re = new RegExp("[\\x00-\\x08\\x0B\\x0C\\x0E-\\x1F\\x7F-\\x9F]", "g");
  return s.replace(re, "");
}
