import { Toolkit } from "@agentscope-ai/agentscope/tool";
import type { Env } from "../env.d.ts";
import { readResumeTool } from "./tools/read_resume.ts";
import { sendResumeTool } from "./tools/send_resume.ts";

/**
 * 构造带 read_resume + send_resume 的 Toolkit。
 * builtInSkillTool:false 避免注册依赖 node 文件系统的内置技能工具。
 * @param env 环境绑定
 * @param sessionId 当前会话(供 send_resume 归属日志与限频)
 * @returns 注册了自定义工具的 Toolkit
 */
export function buildToolkit(env: Env, sessionId: string): Toolkit {
  const toolkit = new Toolkit({ builtInSkillTool: false });
  toolkit.registerToolFunction(readResumeTool());
  toolkit.registerToolFunction(sendResumeTool(env, sessionId));
  return toolkit;
}
