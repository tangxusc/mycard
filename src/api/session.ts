import type { Env } from "../env.d.ts";
import { json, jsonError } from "../lib/json.ts";
import { loadConfig } from "../config.ts";
import { SessionStore } from "../store/sessions.ts";
import { sha256Hex } from "../lib/hash.ts";
import { buildSetCookie, getCookie } from "../lib/cookie.ts";
import { WELCOME } from "../content.ts";

// 会话 cookie 名与有效期(2 小时,足够一次交互式对话)
export const SESSION_COOKIE = "sid";
const SESSION_COOKIE_MAX_AGE = 2 * 60 * 60;

/**
 * 创建会话:分配 uuid,记录 IP 哈希与 UA,通过 cookie 下发会话标识。
 * @param request 入站请求
 * @param env 环境绑定
 * @returns 含 sessionId、tokenBudget、欢迎词的响应
 */
export async function createSession(
  request: Request,
  env: Env,
): Promise<Response> {
  const cfg = loadConfig(env);
  const store = new SessionStore(env.DB);

  // 客户端 IP 仅存哈希(隐私保护 + 防刷统计)
  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
  const ipHash = await sha256Hex(ip);
  const userAgent = request.headers.get("User-Agent");

  const now = Date.now();

  // IP 维度限流:窗内会话数或累计 token 达上限则拒绝新建会话。
  // unknown(拿不到真实 IP)豁免,否则此类请求会共享同一哈希互相误伤。
  if (ip !== "unknown") {
    const usage = await store.getIpUsageWithin(
      ipHash,
      cfg.ipRateLimitWindowMs,
      now,
    );
    if (
      usage.sessions >= cfg.ipSessionLimit ||
      usage.tokens >= cfg.ipTokenLimit
    ) {
      return jsonError(
        429,
        "ip_rate_limited",
        `访问过于频繁:同一网络 ${cfg.ipRateLimitDays} 天内最多创建 ${cfg.ipSessionLimit} 个会话或消耗 ${cfg.ipTokenLimit} token,请稍后再来。`,
      );
    }
  }

  const session = await store.create(now, { ipHash, userAgent });

  const body = {
    sessionId: session.id,
    tokenBudget: cfg.tokenBudget,
    welcome: WELCOME,
  };
  // 同时把会话 id 写入 httpOnly cookie,后续 /api/chat 从 cookie 读取
  return json(body, {
    status: 201,
    headers: {
      "Set-Cookie": buildSetCookie(
        SESSION_COOKIE,
        session.id,
        SESSION_COOKIE_MAX_AGE,
      ),
    },
  });
}

/**
 * 查询当前会话状态(token 用量与是否已断开)。
 * 会话标识优先取 cookie,回退查询参数 ?session=。
 * @param request 入站请求
 * @param env 环境绑定
 * @returns 会话状态响应;会话不存在返回 404
 */
export async function sessionStatus(
  request: Request,
  env: Env,
): Promise<Response> {
  const cfg = loadConfig(env);
  const store = new SessionStore(env.DB);
  const url = new URL(request.url);
  const sid =
    getCookie(request, SESSION_COOKIE) ?? url.searchParams.get("session");
  if (!sid) {
    return jsonError(400, "missing_session", "缺少会话标识");
  }
  const session = await store.get(sid);
  if (!session) {
    return jsonError(404, "session_not_found", "会话不存在");
  }
  return json({
    sessionId: session.id,
    tokensUsed: session.tokens_used,
    tokenBudget: cfg.tokenBudget,
    turns: session.turns,
    disconnected: session.status === "disconnected",
  });
}

/**
 * 返回欢迎词内容(前端登录 banner 使用)。
 * @returns 含 welcome 字段的响应
 */
export function welcome(): Response {
  return json({ welcome: WELCOME });
}
