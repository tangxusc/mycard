import { json } from "../lib/json.ts";

/**
 * 健康检查端点:返回服务存活状态。
 * 用于部署冒烟与监控探活。
 * @returns 固定的 ok 响应
 */
export function health(): Response {
  return json({ status: "ok", service: "mycard" });
}
