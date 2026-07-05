/**
 * 从请求中解析指定名称的 cookie 值。
 * @param request 入站请求
 * @param name cookie 名
 * @returns cookie 值;不存在返回 null
 */
export function getCookie(request: Request, name: string): string | null {
  const header = request.headers.get("Cookie");
  if (!header) return null;
  // Cookie 头形如 "a=1; b=2";按分号拆分后匹配名称
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return null;
}

/**
 * 构造一个 httpOnly + Secure + SameSite=Strict 的 Set-Cookie 头值。
 * @param name cookie 名
 * @param value cookie 值
 * @param maxAgeSec 有效期(秒)
 * @returns Set-Cookie 头字符串
 */
export function buildSetCookie(
  name: string,
  value: string,
  maxAgeSec: number,
): string {
  // httpOnly 防 XSS 读取;Secure 仅 HTTPS;SameSite=Strict 防 CSRF;Path=/ 全站可用
  return `${name}=${encodeURIComponent(value)}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${maxAgeSec}`;
}
