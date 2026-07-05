// 邮件发送状态
export type EmailStatus = "sent" | "failed" | "rate_limited";

// 邮件日志行:与 email_log 表对应
export interface EmailLogRow {
  id: number;
  email: string;
  session_id: string | null;
  status: EmailStatus;
  provider_id: string | null;
  created_at: number;
}

/**
 * 邮件日志存储:发信审计 + 7 天限频的权威判定源。
 * KV 仅作快路径缓存;最终以本表最近 status='sent' 记录为准,消除 KV 最终一致的漏判。
 */
export class EmailLogStore {
  constructor(private readonly db: D1Database) {}

  /**
   * 写入一条邮件日志。
   * @param input 日志字段(email 需已归一化为小写)
   * @param now 记录时间(epoch ms)
   */
  async insert(
    input: {
      email: string;
      sessionId?: string | null;
      status: EmailStatus;
      providerId?: string | null;
    },
    now: number,
  ): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO email_log (email, session_id, status, provider_id, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5)`,
      )
      .bind(
        input.email,
        input.sessionId ?? null,
        input.status,
        input.providerId ?? null,
        now,
      )
      .run();
  }

  /**
   * 判断某邮箱在限频窗口内是否已成功发送过。
   * @param email 归一化后的收件人(小写)
   * @param windowMs 限频窗口毫秒数(如 7 天)
   * @param now 当前时间(epoch ms)
   * @returns 窗口内存在 status='sent' 记录返回 true(应拒绝再次发送)
   */
  async hasSentWithin(
    email: string,
    windowMs: number,
    now: number,
  ): Promise<boolean> {
    // 仅统计成功发送;失败/被限频的记录不占用限频额度
    const row = await this.db
      .prepare(
        `SELECT COUNT(*) AS n FROM email_log
         WHERE email = ?1 AND status = 'sent' AND created_at >= ?2`,
      )
      .bind(email, now - windowMs)
      .first<{ n: number }>();
    return (row?.n ?? 0) > 0;
  }
}
