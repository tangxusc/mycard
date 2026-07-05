// 欢迎词与简历随代码打包(见 wrangler.jsonc 的 Text 规则)。
// 集中在此导出,便于 API 与工具引用,也便于测试替换。
import welcomeMd from "../content/welcome.md";
import resumeMd from "../content/resume.md";

// 欢迎词 + 自我介绍(SSH 登录后打印)
export const WELCOME: string = welcomeMd;

// 简历正文(read_resume 返回、send_resume 发送)
export const RESUME: string = resumeMd;
