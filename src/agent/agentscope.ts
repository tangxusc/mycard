import { Agent } from "@agentscope-ai/agentscope/agent";
import { DeepSeekChatModel } from "@agentscope-ai/agentscope/model";
import { Toolkit } from "@agentscope-ai/agentscope/tool";
import { UserMsg, getTextContent } from "@agentscope-ai/agentscope/message";
import { EventType } from "@agentscope-ai/agentscope/event";
import type { Env } from "../env.d.ts";
import { MAX_TOOL_ITERATIONS } from "../config.ts";
import { D1Storage } from "./d1_storage.ts";
import { buildSystemPrompt } from "./prompt.ts";
import type { ChatAgent, AgentRunResult } from "./types.ts";

/**
 * 基于 @agentscope-ai/agentscope 的 ChatAgent 实现。
 *
 * 关键点:
 * - 用原生 DeepSeekChatModel 调用 DeepSeek。
 * - 记忆存 D1(D1Storage),按 sessionId(=agent_id)隔离。
 * - token 计量:reply() 不返回 usage,故用 replyStream() 迭代事件,
 *   在 MODEL_CALL_END 累加 input_tokens+output_tokens(用于 10k 预算)。
 */
export class AgentScopeChatAgent implements ChatAgent {
  /**
   * @param env 环境绑定(提供 DB 与 DEEPSEEK 配置)
   * @param buildToolkit 可选:构造带自定义工具的 Toolkit(P4 注入 read_resume/send_resume)
   */
  constructor(
    private readonly env: Env,
    private readonly buildToolkit?: (sessionId: string) => Toolkit,
  ) {}

  /**
   * 运行一轮对话。
   * @param sessionId 会话标识(=agent_id)
   * @param userMessage 已校验清洗的用户输入
   * @returns 助手回复文本与本轮 token 消耗
   */
  async run(sessionId: string, userMessage: string): Promise<AgentRunResult> {
    const model = new DeepSeekChatModel({
      modelName: this.env.DEEPSEEK_MODEL,
      apiKey: this.env.DEEPSEEK_API_KEY,
    });

    // 无自定义工具时用禁用内置技能的空 Toolkit,避免加载 node 文件系统相关工具
    const toolkit =
      this.buildToolkit?.(sessionId) ??
      new Toolkit({ builtInSkillTool: false });

    const agent = new Agent({
      name: sessionId, // = agent_state.agent_id,按会话隔离记忆
      sysPrompt: buildSystemPrompt(),
      model,
      maxIters: MAX_TOOL_ITERATIONS, // 工具循环上界,防死循环
      toolkit,
      storage: new D1Storage(this.env.DB), // 自动 load/save 多轮上下文
    });

    // 迭代事件流:边消费边累加 token;生成器 return 值为最终消息
    let tokensUsed = 0;
    const stream = agent.replyStream({
      msgs: UserMsg({ name: "user", content: userMessage }),
    });

    let result = await stream.next();
    while (!result.done) {
      const event = result.value;
      // MODEL_CALL_END 携带该次模型调用的 token 用量
      if (event.type === EventType.MODEL_CALL_END) {
        tokensUsed += event.input_tokens + event.output_tokens;
      }
      result = await stream.next();
    }
    // 生成器结束时 result.value 为最终回复 Msg
    const finalMsg = result.value;

    return {
      // getTextContent 可能返回 null(如仅有工具调用无文本);兜底为空串
      reply: getTextContent(finalMsg) ?? "",
      tokensUsed,
    };
  }
}
