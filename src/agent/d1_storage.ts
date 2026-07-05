import { StorageBase, type AgentState } from "@agentscope-ai/agentscope/storage";
import type { Msg } from "@agentscope-ai/agentscope/message";

/**
 * 基于 Cloudflare D1 的 AgentScope 存储实现。
 *
 * 职责:把 Agent 的完整状态(对话历史 context + 元数据 metadata)持久化到 D1 的 agent_state 表,
 * 使 Worker 每次请求新建的 Agent 能跨请求恢复上下文,实现多轮对话记忆。
 *
 * 用法:构造时注入 D1Database,作为 storage 传给 Agent;reply/replyStream 会自动 load/save。
 * 实现参考已实测的 ~/code/workers-agentscope。
 */
export class D1Storage extends StorageBase {
  constructor(private readonly db: D1Database) {
    super();
  }

  /**
   * 从 D1 加载指定 agent 的完整状态。
   * @param options.agentId 会话/agent 标识(等于 Agent.name = sessions.id)
   * @returns 该 agent 的状态;无记录返回空状态(首轮对话)
   * @throws 当 context/metadata 存储的不是合法 JSON 时,JSON.parse 抛错
   */
  async loadAgentState(options?: { agentId?: string }): Promise<AgentState> {
    const agentId = options?.agentId ?? "default";
    const row = await this.db
      .prepare("SELECT context, metadata FROM agent_state WHERE agent_id = ?")
      .bind(agentId)
      .first<{ context: string; metadata: string }>();

    // 首轮无记录:返回空上下文供 Agent 初始化
    if (!row) {
      return { context: [], metadata: {} };
    }
    return {
      context: JSON.parse(row.context) as Msg[],
      metadata: JSON.parse(row.metadata) as Record<string, unknown>,
    };
  }

  /**
   * 将指定 agent 的完整状态写回 D1(整体覆盖)。
   * @param options.agentId 会话/agent 标识
   * @param options.context 需保存的对话历史
   * @param options.metadata 需保存的元数据(replyId/curIter/curSummary 等)
   */
  async saveAgentState(options: {
    agentId?: string;
    context: Msg[];
    metadata: Record<string, unknown>;
  }): Promise<void> {
    const agentId = options.agentId ?? "default";
    // UPSERT:首轮 INSERT,后续同 agentId 走 ON CONFLICT 覆盖。
    // 用命名参数复用绑定值,避免重复传参。
    await this.db
      .prepare(
        `INSERT INTO agent_state (agent_id, context, metadata, updated_at)
         VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT(agent_id) DO UPDATE SET
           context = ?2, metadata = ?3, updated_at = ?4`,
      )
      .bind(
        agentId,
        JSON.stringify(options.context),
        JSON.stringify(options.metadata),
        new Date().toISOString(),
      )
      .run();
  }

  // offloadContext:继承基类 no-op(仅记忆压缩时需要,本项目不启用)
}
