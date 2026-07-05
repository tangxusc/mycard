import { uuid } from "../lib/uuid.ts";

// 会话状态:与 sessions 表一一对应
export interface SessionRow {
  id: string;
  created_at: number;
  last_active_at: number;
  tokens_used: number;
  turns: number;
  status: "active" | "disconnected";
  ip_hash: string | null;
  user_agent: string | null;
}

// 创建会话时的可选元数据
export interface CreateSessionInput {
  ipHash?: string | null;
  userAgent?: string | null;
}

/**
 * 会话存储:封装 sessions 表的读写与 token 预算累加。
 * 选择显式 store 类而非散落 SQL,便于测试与在 API 层复用。
 */
export class SessionStore {
  constructor(private readonly db: D1Database) {}

  /**
   * 创建新会话。
   * @param now 当前时间(epoch ms);由调用方注入以便测试可控
   * @param input 可选的 IP 哈希与 UA
   * @returns 新建的会话行
   */
  async create(now: number, input: CreateSessionInput = {}): Promise<SessionRow> {
    const id = uuid();
    const row: SessionRow = {
      id,
      created_at: now,
      last_active_at: now,
      tokens_used: 0,
      turns: 0,
      status: "active",
      ip_hash: input.ipHash ?? null,
      user_agent: input.userAgent ?? null,
    };
    await this.db
      .prepare(
        `INSERT INTO sessions (id, created_at, last_active_at, tokens_used, turns, status, ip_hash, user_agent)
         VALUES (?1, ?2, ?2, 0, 0, 'active', ?3, ?4)`,
      )
      .bind(id, now, row.ip_hash, row.user_agent)
      .run();
    return row;
  }

  /**
   * 按 id 读取会话。
   * @param id 会话 id
   * @returns 会话行;不存在返回 null
   */
  async get(id: string): Promise<SessionRow | null> {
    const row = await this.db
      .prepare("SELECT * FROM sessions WHERE id = ?")
      .bind(id)
      .first<SessionRow>();
    return row ?? null;
  }

  /**
   * 一轮对话结束后累加 token 消耗与轮数,并更新活跃时间。
   * 若累加后达到或超过预算,则同时把状态置为 disconnected(强制断开)。
   * @param id 会话 id
   * @param deltaTokens 本轮消耗的 token 增量
   * @param budget token 预算上限
   * @param now 当前时间(epoch ms)
   * @returns 更新后的会话行;会话不存在返回 null
   */
  async recordTurn(
    id: string,
    deltaTokens: number,
    budget: number,
    now: number,
  ): Promise<SessionRow | null> {
    // 增量为负视为 0,避免异常 usage 破坏累加值
    const delta = deltaTokens > 0 ? deltaTokens : 0;
    // 在一条 UPDATE 内完成累加与断开判定:CASE 保证达到预算即置 disconnected
    await this.db
      .prepare(
        `UPDATE sessions
         SET tokens_used = tokens_used + ?2,
             turns = turns + 1,
             last_active_at = ?3,
             status = CASE WHEN tokens_used + ?2 >= ?4 THEN 'disconnected' ELSE status END
         WHERE id = ?1`,
      )
      .bind(id, delta, now, budget)
      .run();
    return this.get(id);
  }

  /**
   * 判断会话是否仍可继续对话(存在且处于 active)。
   * @param id 会话 id
   * @returns 可继续返回会话行;否则返回 null
   */
  async getActive(id: string): Promise<SessionRow | null> {
    const row = await this.get(id);
    if (!row || row.status !== "active") return null;
    return row;
  }

  /**
   * 统计某 IP 哈希在时间窗内的会话数与累计 token 用量(IP 维度限流用)。
   * 数据源即本表:token 随每轮 recordTurn 动态累加,D1 是唯一权威,
   * 故直接聚合而非用 KV 缓存(缓存必与 D1 漂移)。
   * @param ipHash 客户端 IP 的 sha256 哈希
   * @param windowMs 时间窗毫秒数
   * @param now 当前时间(epoch ms)
   * @returns 窗内会话数(sessions)与 token 累计(tokens)
   */
  async getIpUsageWithin(
    ipHash: string,
    windowMs: number,
    now: number,
  ): Promise<{ sessions: number; tokens: number }> {
    // COALESCE 保证无匹配行时 SUM 返回 0 而非 null;created_at >= 为窗口下界(含边界)
    const row = await this.db
      .prepare(
        `SELECT COUNT(*) AS n, COALESCE(SUM(tokens_used), 0) AS t
         FROM sessions
         WHERE ip_hash = ?1 AND created_at >= ?2`,
      )
      .bind(ipHash, now - windowMs)
      .first<{ n: number; t: number }>();
    return { sessions: row?.n ?? 0, tokens: row?.t ?? 0 };
  }
}
