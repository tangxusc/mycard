import type { Env } from "../env.d.ts";
import { sha256Hex } from "../lib/hash.ts";

/**
 * 构造邮箱限频的 KV key。
 * @param emailHash 邮箱的 sha256 摘要
 * @returns KV key
 */
function rateKey(emailHash: string): string {
  return `email:${emailHash}`;
}

/**
 * 查询某邮箱是否在 KV 快路径中处于限频状态。
 * @param env 环境绑定
 * @param email 归一化邮箱
 * @returns 存在未过期的限频键返回 true
 */
export async function isRateLimitedKV(
  env: Env,
  email: string,
): Promise<boolean> {
  const hash = await sha256Hex(email);
  const v = await env.KV.get(rateKey(hash));
  return v !== null;
}

/**
 * 在 KV 中登记一次成功发送,设置到期 TTL(限频窗口)。
 * @param env 环境绑定
 * @param email 归一化邮箱
 * @param ttlSec 限频窗口秒数(如 7 天)
 * @param now 当前时间(epoch ms),写入值便于排查
 */
export async function markSentKV(
  env: Env,
  email: string,
  ttlSec: number,
  now: number,
): Promise<void> {
  const hash = await sha256Hex(email);
  // 值存发送时间戳;TTL 到期后自动删除,实现窗口过期
  await env.KV.put(rateKey(hash), String(now), { expirationTtl: ttlSec });
}
