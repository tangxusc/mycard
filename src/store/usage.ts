// 统计聚合查询:供 admin 后台展示。只读,不改数据。

// 概览统计结构
export interface StatsSummary {
  totalSessions: number;
  activeSessions: number;
  disconnectedSessions: number;
  totalTokens: number;
  totalTurns: number;
  emailsSent: number;
  emailsFailed: number;
}

// 会话列表项(不含完整对话,列表用)
export interface SessionListItem {
  id: string;
  created_at: number;
  tokens_used: number;
  turns: number;
  status: string;
}

/**
 * 统计查询存储。
 */
export class UsageStore {
  constructor(private readonly db: D1Database) {}

  /**
   * 聚合概览统计。
   * @returns 各维度汇总
   */
  async summary(): Promise<StatsSummary> {
    // 会话维度聚合
    const s = await this.db
      .prepare(
        `SELECT
           COUNT(*) AS total,
           COALESCE(SUM(CASE WHEN status='active' THEN 1 ELSE 0 END), 0) AS active,
           COALESCE(SUM(CASE WHEN status='disconnected' THEN 1 ELSE 0 END), 0) AS disconnected,
           COALESCE(SUM(tokens_used), 0) AS tokens,
           COALESCE(SUM(turns), 0) AS turns
         FROM sessions`,
      )
      .first<{
        total: number;
        active: number;
        disconnected: number;
        tokens: number;
        turns: number;
      }>();

    // 邮件维度聚合
    const e = await this.db
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN status='sent' THEN 1 ELSE 0 END), 0) AS sent,
           COALESCE(SUM(CASE WHEN status='failed' THEN 1 ELSE 0 END), 0) AS failed
         FROM email_log`,
      )
      .first<{ sent: number; failed: number }>();

    return {
      totalSessions: s?.total ?? 0,
      activeSessions: s?.active ?? 0,
      disconnectedSessions: s?.disconnected ?? 0,
      totalTokens: s?.tokens ?? 0,
      totalTurns: s?.turns ?? 0,
      emailsSent: e?.sent ?? 0,
      emailsFailed: e?.failed ?? 0,
    };
  }

  /**
   * 分页会话列表(按创建时间倒序)。
   * @param limit 每页条数(上限 100)
   * @param offset 偏移
   * @returns 会话列表项数组
   */
  async listSessions(
    limit: number,
    offset: number,
  ): Promise<SessionListItem[]> {
    // 限制 limit 上界,防一次拉取过多
    const capped = Math.min(Math.max(limit, 1), 100);
    const rows = await this.db
      .prepare(
        `SELECT id, created_at, tokens_used, turns, status
         FROM sessions ORDER BY created_at DESC LIMIT ?1 OFFSET ?2`,
      )
      .bind(capped, Math.max(offset, 0))
      .all<SessionListItem>();
    return rows.results ?? [];
  }

  /**
   * 读取单会话的对话历史(从 agent_state.context 解析)。
   * @param sessionId 会话 id
   * @returns 消息数组(AgentScope Msg 的 JSON);会话无记忆返回空数组
   */
  async getConversation(sessionId: string): Promise<unknown[]> {
    const row = await this.db
      .prepare("SELECT context FROM agent_state WHERE agent_id = ?")
      .bind(sessionId)
      .first<{ context: string }>();
    if (!row) return [];
    try {
      return JSON.parse(row.context) as unknown[];
    } catch {
      // context 非法 JSON 时返回空,避免 admin 页崩溃
      return [];
    }
  }
}
