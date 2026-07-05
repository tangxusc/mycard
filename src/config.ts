import type { Env } from "./env.d.ts";

/**
 * 从 Env 解析数值型配置,提供默认值兜底。
 * @param env Worker 环境绑定
 * @returns 解析后的运行时配置常量
 */
export function loadConfig(env: Env) {
  return {
    // 每会话 token 预算;累加 usage.total_tokens 达到即强制断开
    tokenBudget: parseIntOr(env.TOKEN_BUDGET, 10000),
    // 同一邮箱发送简历的限频天数
    emailRateLimitDays: parseIntOr(env.EMAIL_RATE_LIMIT_DAYS, 7),
  };
}

// 用户输入 message 的最大字节数(防滥用与超长 prompt)
export const MAX_MESSAGE_BYTES = 4096;
// 单轮对话内工具调用的最大次数(防模型陷入工具死循环)
export const MAX_TOOL_ITERATIONS = 5;

/**
 * 安全解析整数;非法或非正数时返回默认值。
 * @param raw 原始字符串(可能为 undefined)
 * @param fallback 解析失败时的默认值
 * @returns 解析出的正整数或默认值
 */
function parseIntOr(raw: string | undefined, fallback: number): number {
  const n = Number.parseInt(raw ?? "", 10);
  // 仅接受有限正整数,避免 0/负数/NaN 破坏预算逻辑
  return Number.isFinite(n) && n > 0 ? n : fallback;
}
