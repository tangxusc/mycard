import { z } from "zod";
import type { Tool } from "@agentscope-ai/agentscope/tool";
import type { Env } from "../../env.d.ts";
import { RESUME } from "../../content.ts";
import { loadConfig } from "../../config.ts";
import { validateEmail } from "../../lib/validation.ts";
import { EmailLogStore } from "../../store/email_log.ts";
import { sendEmail } from "../../services/email.ts";
import { isRateLimitedKV, markSentKV } from "../../services/ratelimit.ts";

// 一天的毫秒数,用于把限频天数换算为窗口
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * 构造 send_resume 工具:把简历发送到访客邮箱,带 7 天限频。
 *
 * 安全要点:邮箱只取自工具参数并在工具内独立校验(不信任模型输出);
 * 限频以 D1 email_log 为权威,KV 为快路径;发送前后双写。
 *
 * @param env 环境绑定
 * @param sessionId 触发发送的会话(写入日志归属)
 * @returns AgentScope Tool 定义
 */
export function sendResumeTool(env: Env, sessionId: string): Tool {
  const cfg = loadConfig(env);
  const windowMs = cfg.emailRateLimitDays * DAY_MS;
  const windowSec = cfg.emailRateLimitDays * 24 * 60 * 60;
  const emailLog = new EmailLogStore(env.DB);

  return {
    name: "send_resume",
    description:
      "当访客明确希望获取简历且已提供邮箱时,调用本工具把简历发送到该邮箱。每个邮箱 7 天内只能发送一次。",
    inputSchema: z.object({
      email: z.string().describe("访客提供的收件邮箱地址"),
    }),
    async call(input: { email: string }): Promise<string> {
      // 1. 工具内独立校验邮箱(防模型注入非法/多地址)
      const v = validateEmail(input.email);
      if (!v.ok) {
        return `发送失败:邮箱地址不合法(${v.reason})。请向访客确认正确的邮箱。`;
      }
      const email = v.value;
      const now = Date.now();

      // 2. 限频检查:先 KV 快路径,再 D1 权威判定
      const kvLimited = await isRateLimitedKV(env, email);
      const d1Limited = await emailLog.hasSentWithin(email, windowMs, now);
      if (kvLimited || d1Limited) {
        await emailLog.insert(
          { email, sessionId, status: "rate_limited" },
          now,
        );
        return `该邮箱 ${email} 在最近 ${cfg.emailRateLimitDays} 天内已收到过简历,暂时无法重复发送。`;
      }

      // 3. 通过 Resend 发送简历
      const sent = await sendEmail(
        env,
        email,
        "主人的简历",
        RESUME,
      );
      if (!sent.ok) {
        await emailLog.insert({ email, sessionId, status: "failed" }, now);
        return `发送失败:邮件服务暂时不可用(${sent.reason})。请稍后再试。`;
      }

      // 4. 成功:双写 D1 日志与 KV 限频键
      await emailLog.insert(
        { email, sessionId, status: "sent", providerId: sent.providerId },
        now,
      );
      await markSentKV(env, email, windowSec, now);
      return `已将简历发送至 ${email},请查收(含垃圾邮件箱)。`;
    },
  };
}
