import type { Env } from "./env.d.ts";
import { Router } from "./router.ts";
import { health } from "./api/health.ts";
import { createSession, sessionStatus, welcome } from "./api/session.ts";
import { chat } from "./api/chat.ts";
import { adminLogin, adminLogout } from "./api/admin/auth.ts";
import {
  adminStats,
  adminSessions,
  adminSessionDetail,
} from "./api/admin/stats.ts";

/**
 * 构建路由表。抽成函数便于测试单独实例化。
 * 后续阶段在此注册 /api/chat、/api/admin/* 等路由。
 */
function buildRouter(): Router {
  const router = new Router();
  router.add("GET", "/api/health", () => health());
  router.add("GET", "/api/welcome", () => welcome());
  router.add("POST", "/api/session", (req, env) => createSession(req, env));
  router.add("GET", "/api/session/status", (req, env) =>
    sessionStatus(req, env),
  );
  router.add("POST", "/api/chat", (req, env) => chat(req, env));
  // admin 后台
  router.add("POST", "/api/admin/login", (req, env) => adminLogin(req, env));
  router.add("POST", "/api/admin/logout", (req, env) => adminLogout(req, env));
  router.add("GET", "/api/admin/stats", (req, env) => adminStats(req, env));
  router.add("GET", "/api/admin/sessions", (req, env) =>
    adminSessions(req, env),
  );
  router.add("GET", "/api/admin/sessions/:id", (req, env, _ctx, params) =>
    adminSessionDetail(req, env, params),
  );
  return router;
}

// 单例路由表(Worker isolate 生命周期内复用)
const router = buildRouter();

export default {
  /**
   * Worker 入口:/api/* 走 API 路由,其余交给静态资源(终端页面)。
   * @param request 入站请求
   * @param env 环境绑定
   * @param ctx 执行上下文
   * @returns 响应
   */
  async fetch(
    request: Request,
    env: Env,
    ctx: ExecutionContext,
  ): Promise<Response> {
    const url = new URL(request.url);

    // API 请求交给路由表;未匹配到具体路由则返回 404
    if (url.pathname.startsWith("/api/")) {
      const res = await router.dispatch(request, env, ctx);
      if (res) return res;
      return new Response(
        JSON.stringify({ error: "not_found", message: "接口不存在" }),
        { status: 404, headers: { "Content-Type": "application/json; charset=utf-8" } },
      );
    }

    // 非 API 请求返回静态资源(index.html 等终端页面)
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
