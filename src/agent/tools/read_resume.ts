import { z } from "zod";
import type { Tool } from "@agentscope-ai/agentscope/tool";
import { RESUME } from "../../content.ts";

/**
 * 构造 read_resume 工具:返回主人简历正文。
 * 纯本地读取打包内容,无副作用、无文件系统访问(避免 Workers 不支持的能力)。
 * @returns AgentScope Tool 定义
 */
export function readResumeTool(): Tool {
  return {
    name: "read_resume",
    description:
      "读取主人的完整简历正文,用于回答访客关于技能、项目经历、教育背景等问题。无需参数。",
    // 无参数工具:空对象 schema
    inputSchema: z.object({}),
    call(): string {
      return RESUME;
    },
  };
}
