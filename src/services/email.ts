import type { Env } from "../env.d.ts";

// Resend 发送接口地址
const RESEND_ENDPOINT = "https://api.resend.com/emails";

// 发送结果:成功带 provider 消息 id;失败带原因
export type SendEmailResult =
  | { ok: true; providerId: string }
  | { ok: false; reason: string };

/**
 * 通过 Resend HTTP API 发送邮件。
 * @param env 环境绑定(提供 RESEND_API_KEY 与 RESEND_FROM)
 * @param to 收件人(已校验归一化)
 * @param subject 邮件主题
 * @param text 纯文本正文
 * @returns 发送结果
 * @throws 不抛出;网络/接口异常统一转为 { ok:false }
 */
export async function sendEmail(
  env: Env,
  to: string,
  subject: string,
  text: string,
): Promise<SendEmailResult> {
  try {
    const res = await fetch(RESEND_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: env.RESEND_FROM,
        to,
        subject,
        text,
      }),
    });
    if (!res.ok) {
      // 记录状态码便于排查(如 429 额度、403 域名未验证)
      return { ok: false, reason: `resend_http_${res.status}` };
    }
    const data = (await res.json()) as { id?: string };
    if (!data.id) {
      return { ok: false, reason: "resend_no_id" };
    }
    return { ok: true, providerId: data.id };
  } catch {
    return { ok: false, reason: "resend_network_error" };
  }
}
