// .md 文件经 wrangler Text 规则打包为字符串模块;声明其默认导出类型
declare module "*.md" {
  const content: string;
  export default content;
}
