import type { Env } from "../env.d.ts";

/**
 * 一轮对话的运行结果。
 * reply: 助手最终回复文本;tokensUsed: 本轮消耗 token(input+output 累加)。
 */
export interface AgentRunResult {
  reply: string;
  tokensUsed: number;
}

/**
 * 一轮对话的运行上下文(供工具使用)。
 * sessionId 用于会话隔离与限频归属;env 提供 D1/KV/secrets 等绑定。
 */
export interface ToolContext {
  sessionId: string;
  env: Env;
}

/**
 * 框架无关的 Agent 接口。
 * 具体实现由 @agentscope-ai/agentscope 提供(见 agentscope.ts),
 * 该接口用于隔离框架、便于测试 mock 与未来替换。
 */
export interface ChatAgent {
  /**
   * 运行一轮对话。
   * @param sessionId 会话标识(等于 AgentScope 的 agent_id,实现记忆隔离)
   * @param userMessage 用户输入(已校验清洗)
   * @returns 助手回复与本轮 token 消耗
   */
  run(sessionId: string, userMessage: string): Promise<AgentRunResult>;
}
