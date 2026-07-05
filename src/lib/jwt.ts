// 基于 Web Crypto 的 HMAC-SHA256 JWT 实现(不引三方库,保持 Workers bundle 纯净)。

const encoder = new TextEncoder();

// JWT payload 结构:sub 固定为 admin,exp 为过期时间(epoch 秒)
export interface JwtPayload {
  sub: string;
  exp: number;
  // jti:token 唯一 id,用于 KV 黑名单登出
  jti: string;
}

/**
 * base64url 编码(无填充)。
 * @param bytes 待编码字节
 * @returns base64url 字符串
 */
function b64url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * base64url 解码为字符串。
 * @param s base64url 字符串
 * @returns 解码后的字符串
 */
function b64urlDecode(s: string): string {
  const pad = s.length % 4 === 0 ? "" : "=".repeat(4 - (s.length % 4));
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + pad;
  return atob(b64);
}

/**
 * 导入 HMAC 密钥。
 * @param secret 密钥字符串
 * @returns CryptoKey
 */
async function importKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

/**
 * 签发 JWT。
 * @param payload JWT 载荷
 * @param secret HMAC 密钥
 * @returns 紧凑格式 JWT 字符串
 */
export async function signJwt(
  payload: JwtPayload,
  secret: string,
): Promise<string> {
  const header = { alg: "HS256", typ: "JWT" };
  const headerB64 = b64url(encoder.encode(JSON.stringify(header)));
  const payloadB64 = b64url(encoder.encode(JSON.stringify(payload)));
  const data = `${headerB64}.${payloadB64}`;
  const key = await importKey(secret);
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(data));
  return `${data}.${b64url(new Uint8Array(sig))}`;
}

/**
 * 校验 JWT 并返回载荷。
 * @param token JWT 字符串
 * @param secret HMAC 密钥
 * @param nowSec 当前时间(epoch 秒),用于过期判定
 * @returns 校验通过返回载荷;签名不符/格式错/过期返回 null
 */
export async function verifyJwt(
  token: string,
  secret: string,
  nowSec: number,
): Promise<JwtPayload | null> {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;
  const data = `${headerB64}.${payloadB64}`;
  const key = await importKey(secret);

  // 用 crypto.subtle.verify 做恒定时间签名校验
  let sigBytes: Uint8Array;
  try {
    const bin = b64urlDecode(sigB64!);
    sigBytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
  const valid = await crypto.subtle.verify(
    "HMAC",
    key,
    sigBytes,
    encoder.encode(data),
  );
  if (!valid) return null;

  // 解析载荷并校验过期
  let payload: JwtPayload;
  try {
    payload = JSON.parse(b64urlDecode(payloadB64!)) as JwtPayload;
  } catch {
    return null;
  }
  if (typeof payload.exp !== "number" || payload.exp < nowSec) return null;
  return payload;
}

/**
 * 恒定时间字符串比较,防时序攻击(用于密码校验)。
 * @param a 字符串 a
 * @param b 字符串 b
 * @returns 相等返回 true
 */
export function constantTimeEqual(a: string, b: string): boolean {
  const ab = encoder.encode(a);
  const bb = encoder.encode(b);
  // 长度不同也走完整循环,避免因长度提前返回泄露信息
  let diff = ab.length ^ bb.length;
  const len = Math.max(ab.length, bb.length);
  for (let i = 0; i < len; i++) {
    diff |= (ab[i] ?? 0) ^ (bb[i] ?? 0);
  }
  return diff === 0;
}
