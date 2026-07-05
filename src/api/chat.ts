import type { Env } from "../env.d.ts";
import { json, jsonError } from "../lib/json.ts";
import { loadConfig } from "../config.ts";
import { SessionStore } from "../store/sessions.ts";
import { getCookie } from "../lib/cookie.ts";
import { validateMessage } from "../lib/validation.ts";
import { sha256Hex } from "../lib/hash.ts";
import { SESSION_COOKIE } from "./session.ts";
import { AgentScopeChatAgent } from "../agent/agentscope.ts";
import { buildToolkit } from "../agent/toolkit.ts";
import type { ChatAgent } from "../agent/types.ts";

// 模块级惰性缓存 unknown IP 的哈希:CF-Connecting-IP 缺失时会话 ip_hash 即此值,
// 需豁免限流(否则本地/无 IP 请求会共享同一哈希互相累加而误触上限)。
// 惰性计算避免 top-level await 让模块加载异步化。
let unknownIpHashCache: string | null = null;
async function getUnknownIpHash(): Promise<string> {
  if (unknownIpHashCache === null) {
    unknownIpHashCache = await sha256Hex("unknown");
  }
  return unknownIpHashCache;
}

/**
 * 处理一轮对话。
 * 流程:取会话 → 校验活跃与输入 → 运行 agent → 累加 token 并判定断开 → 返回回复。
 * @param request 入站请求(body: { message })
 * @param env 环境绑定
 * @param agentOverride 可选:注入自定义 ChatAgent(测试用,避免真实调用 DeepSeek)
 * @returns 对话响应
 */
export async function chat(
  request: Request,
  env: Env,
  agentOverride?: ChatAgent,
): Promise<Response> {
  const cfg = loadConfig(env);
  const store = new SessionStore(env.DB);

  // 会话标识:优先 cookie,回退 body.sessionId
  let body: { message?: unknown; sessionId?: unknown };
  try {
    body = await request.json();
  } catch {
    return jsonError(400, "invalid_json", "请求体不是合法 JSON");
  }

  const sid =
    getCookie(request, SESSION_COOKIE) ??
    (typeof body.sessionId === "string" ? body.sessionId : null);
  if (!sid) {
    return jsonError(400, "missing_session", "缺少会话标识");
  }

  // 会话须存在且处于 active;否则视为已断开
  const session = await store.get(sid);
  if (!session) {
    return jsonError(404, "session_not_found", "会话不存在");
  }
  if (session.status !== "active") {
    return json(
      {
        disconnected: true,
        tokensUsed: session.tokens_used,
        tokenBudget: cfg.tokenBudget,
        message: "会话已结束(token 预算已用尽)",
      },
      { status: 409 },
    );
  }

  // 校验并清洗用户输入
  const v = validateMessage(body.message);
  if (!v.ok) {
    return jsonError(400, "invalid_input", v.reason);
  }

  // IP 维度硬上限:token 每轮增长,故每轮校验。复用会话行已存的 ip_hash,
  // 不重复读请求头。放在运行 agent 前,超限这轮不计费、不调模型。
  const unknownIpHash = await getUnknownIpHash();
  if (session.ip_hash && session.ip_hash !== unknownIpHash) {
    const usage = await store.getIpUsageWithin(
      session.ip_hash,
      cfg.ipRateLimitWindowMs,
      Date.now(),
    );
    if (
      usage.sessions >= cfg.ipSessionLimit ||
      usage.tokens >= cfg.ipTokenLimit
    ) {
      // 429 区分"IP 限流"与单会话预算耗尽的 409;disconnected 复用前端终止逻辑
      return json(
        {
          disconnected: true,
          ipRateLimited: true,
          tokensUsed: session.tokens_used,
          tokenBudget: cfg.tokenBudget,
          message: `同一网络用量已达上限(${cfg.ipRateLimitDays} 天内 ${cfg.ipSessionLimit} 会话 / ${cfg.ipTokenLimit} token),会话结束。`,
        },
        { status: 429 },
      );
    }
  }

  // 运行一轮对话(默认用 AgentScope 实现 + 简历工具;测试可注入 mock)
  const agent =
    agentOverride ??
    new AgentScopeChatAgent(env, (sessionId) => buildToolkit(env, sessionId));
  let reply: string;
  let tokensUsed: number;
  try {
    const result = await agent.run(sid, v.value);
    reply = result.reply;
    tokensUsed = result.tokensUsed;
  } catch {
    // 模型/网络异常:不计费,返回 502 让前端提示重试
    return jsonError(502, "agent_error", "AI 服务暂时不可用,请稍后重试");
  }

  // 累加 token 与轮数;达到预算即在库中置为 disconnected
  const now = Date.now();
  const updated = await store.recordTurn(sid, tokensUsed, cfg.tokenBudget, now);
  const disconnected = updated?.status === "disconnected";

  return json({
    reply,
    tokensUsed: updated?.tokens_used ?? tokensUsed,
    tokenBudget: cfg.tokenBudget,
    disconnected,
  });
}
