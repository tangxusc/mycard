/**
 * 统一 JSON 响应构造,保证所有 API 返回一致的 Content-Type 与结构。
 */

// 标准错误响应体结构
export interface ApiError {
  error: string; // 机器可读的错误码,如 "invalid_input"
  message: string; // 人类可读说明
}

/**
 * 构造 JSON 成功响应。
 * @param data 序列化为响应体的数据
 * @param init 额外的 ResponseInit(如自定义状态码、头)
 * @returns Response 对象
 */
export function json(data: unknown, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  headers.set("Content-Type", "application/json; charset=utf-8");
  return new Response(JSON.stringify(data), { ...init, headers });
}

/**
 * 构造 JSON 错误响应。
 * @param status HTTP 状态码
 * @param error 机器可读错误码
 * @param message 人类可读说明
 * @returns Response 对象
 */
export function jsonError(
  status: number,
  error: string,
  message: string,
): Response {
  const body: ApiError = { error, message };
  return json(body, { status });
}
