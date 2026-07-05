// 用于哈希的编码器
const encoder = new TextEncoder();

/**
 * 计算字符串的 SHA-256 十六进制摘要。
 * 用于对 IP、邮箱等敏感值做不可逆哈希(隐私保护 + 可用作 KV key)。
 * @param input 待哈希字符串
 * @returns 64 字符十六进制摘要
 */
export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(input));
  // 将字节数组转为十六进制
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
