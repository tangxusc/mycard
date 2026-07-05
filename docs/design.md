# 我的AI名片

# 业务架构
类似命令行的交互方式,每次访问分配一个会话(uuid),每个会话1w token(超出强制断开);
打开页面仿造linux ssh登录,打印欢迎词同时介绍我自己(欢迎.md);
实现多轮对话了解我的简历和能力(我将在特定路径中提供简历.md文件,llm可调用工具读取);
实现 发送邮件功能,当访问者需要我的简历时,将简历发送到对方邮箱(邮箱7天仅能发送一次);

# admin功能
各维度统计功能
会话列表,多轮对话内容,用量管理

# 技术架构
- agentscope 2.0 typescript
- cloudflare workers,cloudflare kv,cloudflare d1,cloudflare pages 
- llm使用deepseek flash v4 api
- agentscope 2.0中store存储在cloudflare d1中