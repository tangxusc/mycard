import type { Env } from "../../env.d.ts";
import { json, jsonError } from "../../lib/json.ts";
import { UsageStore } from "../../store/usage.ts";
import { isAdminAuthed } from "./auth.ts";

/**
 * admin 鉴权守卫:未登录返回 401,已登录返回 null(放行)。
 * @param request 入站请求
 * @param env 环境绑定
 * @returns 未通过的响应或 null
 */
async function requireAdmin(
  request: Request,
  env: Env,
): Promise<Response | null> {
  if (!(await isAdminAuthed(request, env))) {
    return jsonError(401, "unauthorized", "需要管理员登录");
  }
  return null;
}

/**
 * GET /api/admin/stats:概览统计。
 * @param request 入站请求
 * @param env 环境绑定
 * @returns 统计响应
 */
export async function adminStats(
  request: Request,
  env: Env,
): Promise<Response> {
  const denied = await requireAdmin(request, env);
  if (denied) return denied;
  const store = new UsageStore(env.DB);
  return json(await store.summary());
}

/**
 * GET /api/admin/sessions:分页会话列表。
 * 查询参数:limit(默认 20,上限 100)、offset(默认 0)。
 * @param request 入站请求
 * @param env 环境绑定
 * @returns 会话列表响应
 */
export async function adminSessions(
  request: Request,
  env: Env,
): Promise<Response> {
  const denied = await requireAdmin(request, env);
  if (denied) return denied;
  const url = new URL(request.url);
  const limit = Number.parseInt(url.searchParams.get("limit") ?? "20", 10) || 20;
  const offset = Number.parseInt(url.searchParams.get("offset") ?? "0", 10) || 0;
  const store = new UsageStore(env.DB);
  const items = await store.listSessions(limit, offset);
  return json({ sessions: items });
}

/**
 * GET /api/admin/sessions/:id:单会话对话详情。
 * @param request 入站请求
 * @param env 环境绑定
 * @param params 路径参数(含 id)
 * @returns 对话详情响应
 */
export async function adminSessionDetail(
  request: Request,
  env: Env,
  params: Record<string, string>,
): Promise<Response> {
  const denied = await requireAdmin(request, env);
  if (denied) return denied;
  const id = params.id;
  if (!id) return jsonError(400, "missing_id", "缺少会话 id");
  const store = new UsageStore(env.DB);
  const conversation = await store.getConversation(id);
  return json({ sessionId: id, conversation });
}
