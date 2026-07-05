import type { Env } from "../../env.d.ts";
import { json, jsonError } from "../../lib/json.ts";
import { getCookie, buildSetCookie } from "../../lib/cookie.ts";
import {
  signJwt,
  verifyJwt,
  constantTimeEqual,
  type JwtPayload,
} from "../../lib/jwt.ts";
import { uuid } from "../../lib/uuid.ts";

// admin 会话 cookie 名与有效期(2 小时)
export const ADMIN_COOKIE = "admin_token";
const ADMIN_TOKEN_TTL_SEC = 2 * 60 * 60;
// KV 黑名单 key 前缀(登出的 jti)
const BLACKLIST_PREFIX = "admin_blacklist:";

/**
 * 管理员登录:校验密码,签发 JWT 并写入 httpOnly cookie。
 * @param request 入站请求(body: { password })
 * @param env 环境绑定
 * @returns 登录结果
 */
export async function adminLogin(
  request: Request,
  env: Env,
): Promise<Response> {
  let body: { password?: unknown };
  try {
    body = await request.json();
  } catch {
    return jsonError(400, "invalid_json", "请求体不是合法 JSON");
  }
  const password = typeof body.password === "string" ? body.password : "";
  // 恒定时间比较,防时序攻击
  if (!constantTimeEqual(password, env.ADMIN_PASSWORD)) {
    return jsonError(401, "invalid_credentials", "密码错误");
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const payload: JwtPayload = {
    sub: "admin",
    exp: nowSec + ADMIN_TOKEN_TTL_SEC,
    jti: uuid(),
  };
  const token = await signJwt(payload, env.JWT_SECRET);
  return json(
    { ok: true },
    {
      headers: {
        "Set-Cookie": buildSetCookie(ADMIN_COOKIE, token, ADMIN_TOKEN_TTL_SEC),
      },
    },
  );
}

/**
 * 管理员登出:把当前 token 的 jti 加入 KV 黑名单并清除 cookie。
 * @param request 入站请求
 * @param env 环境绑定
 * @returns 登出结果
 */
export async function adminLogout(
  request: Request,
  env: Env,
): Promise<Response> {
  const token = getCookie(request, ADMIN_COOKIE);
  if (token) {
    const nowSec = Math.floor(Date.now() / 1000);
    const payload = await verifyJwt(token, env.JWT_SECRET, nowSec);
    if (payload) {
      // 黑名单 TTL 设为 token 剩余有效期,过期后自动清理
      const ttl = Math.max(1, payload.exp - nowSec);
      await env.KV.put(BLACKLIST_PREFIX + payload.jti, "1", {
        expirationTtl: ttl,
      });
    }
  }
  // 通过 Max-Age=0 清除 cookie
  return json(
    { ok: true },
    { headers: { "Set-Cookie": buildSetCookie(ADMIN_COOKIE, "", 0) } },
  );
}

/**
 * admin 鉴权:校验请求携带的 JWT 是否有效且未被登出。
 * @param request 入站请求
 * @param env 环境绑定
 * @returns 通过返回 true;否则返回 false
 */
export async function isAdminAuthed(
  request: Request,
  env: Env,
): Promise<boolean> {
  const token = getCookie(request, ADMIN_COOKIE);
  if (!token) return false;
  const nowSec = Math.floor(Date.now() / 1000);
  const payload = await verifyJwt(token, env.JWT_SECRET, nowSec);
  if (!payload) return false;
  // 检查是否已登出(在黑名单中)
  const blacklisted = await env.KV.get(BLACKLIST_PREFIX + payload.jti);
  return blacklisted === null;
}
