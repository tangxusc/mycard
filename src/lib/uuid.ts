/**
 * 生成 uuid v4。Workers 运行时提供 Web 标准 crypto.randomUUID。
 * @returns 形如 "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx" 的字符串
 */
export function uuid(): string {
  return crypto.randomUUID();
}
