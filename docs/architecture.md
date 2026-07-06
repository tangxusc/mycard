# 我的AI名片 · 架构说明

> 本文档与代码同步维护。描述实际实现,非计划。

## 技术栈

- 运行时:Cloudflare Workers(单 Worker 托管静态终端页面 + API)
- 存储:Cloudflare D1(会话/记忆/邮件日志)、KV(邮箱限频、admin 登出黑名单)
- LLM:DeepSeek(`deepseek-chat`),经 `@agentscope-ai/agentscope@0.0.12`(AgentScope 2.0 TS)调用
- 邮件:Resend HTTP API
- 前端:原生 HTML/CSS/JS(无构建);Markdown 渲染用自托管 `marked` + `DOMPurify`
- 测试:vitest 双 project——`workers`(`@cloudflare/vitest-pool-workers`,workerd 运行时)+ `frontend`(jsdom,测前端渲染);fast-check(模糊)+ istanbul 覆盖率

## 目录结构

```
src/
  index.ts              Worker 入口 + 路由分流(/api/* → 路由表,其余 → ASSETS)
  router.ts             轻量路由表(支持 :param)
  config.ts             常量(TOKEN_BUDGET、邮箱/IP 限流参数、MAX_MESSAGE_BYTES、MAX_TOOL_ITERATIONS)
  content.ts            打包导入 welcome.md/resume.md
  env.d.ts              Env 类型(补充 secrets 到 Cloudflare.Env)
  api/
    session.ts          POST /api/session、GET /api/session/status、GET /api/welcome
    chat.ts             POST /api/chat(核心对话)
    health.ts           GET /api/health
    admin/
      auth.ts           登录/登出/鉴权(JWT + KV 黑名单)
      stats.ts          统计/会话列表/会话详情(带 admin 守卫)
  agent/
    types.ts            框架无关 ChatAgent 接口
    agentscope.ts       AgentScope 实现(replyStream 计 token)
    d1_storage.ts       D1Storage extends StorageBase(记忆持久化)
    prompt.ts           系统提示词(职责边界 + 防注入)
    toolkit.ts          注册 read_resume + send_resume
    tools/              两个工具实现
  store/                sessions / email_log / usage 的 D1 封装
  services/             email(Resend)、ratelimit(KV)
  lib/                  json / validation / jwt / cookie / hash / uuid
migrations/0001_init.sql  D1 schema(agent_state / sessions / email_log)
public/                   终端页面(index.html/terminal.*)+ 后台(admin.*)
  markdown.js             Markdown 渲染 + XSS 消毒(浏览器与前端测试共用)
  vendor/                 自托管前端库:marked.umd.js、purify.min.js(不走 CDN)
test/frontend/            前端 DOM 测试(jsdom 环境,独立 tsconfig 引 DOM lib)
```

## 关键流程

### 对话与 token 预算
1. `POST /api/session` 建会话(uuid),写 sessions 表,下发 httpOnly cookie `sid`。
2. `POST /api/chat`:取会话 → 校验 active + 输入 → `AgentScopeChatAgent.run()`。
3. Agent 用 `replyStream()` 迭代事件,在 `MODEL_CALL_END` 累加 `input_tokens+output_tokens`;记忆经 `D1Storage` 存 `agent_state`(agent_id=会话 id)。
4. 轮结束 `recordTurn` 累加 token,达 `TOKEN_BUDGET`(100000)即置 `disconnected`;后续请求返回 409。

### IP 维度限流(滥用防护)
- 目的:单会话 token 预算无法阻止访客反复刷新建新会话绕过成本上限,故增加**按 IP** 的会话数与 token 双硬上限。
- 数据来源:直接对 `sessions` 表聚合(`SessionStore.getIpUsageWithin`):`COUNT(*)` 与 `SUM(tokens_used)` where `ip_hash=? AND created_at >= now-窗口`。token 随每轮动态增长,D1 是唯一权威,不用 KV 缓存(会漂移)。索引 `idx_sessions_ip_created(ip_hash, created_at)`(migration 0002)。
- 两处硬上限检查:①`POST /api/session` 创建期——超限拒绝建会话,返回 **429** `ip_rate_limited`;②`POST /api/chat` 每轮——超限结束当前会话,返回 **429** 带 `disconnected:true`(复用前端终止逻辑)+ `ipRateLimited:true`。均在调用模型前拦截,不计费。
- unknown 豁免:`CF-Connecting-IP` 缺失时回退 `"unknown"`,所有此类请求哈希相同,豁免限流(否则互相误伤、污染本地测试)。
- 配置(env vars,`config.ts` 解析):`IP_RATE_LIMIT_DAYS`(7)、`IP_SESSION_LIMIT`(100)、`IP_TOKEN_LIMIT`(1000000)。

### 发送简历(工具调用)
- 访客索要简历 → 模型调 `send_resume(email)`。
- 工具内独立校验邮箱(不信任模型)→ KV 快路径 + D1 权威双查 7 天限频 → Resend 发送 → 双写 email_log(sent)+ KV(TTL 7 天)。

### Admin 后台(/admin)
- 密码(secret `ADMIN_PASSWORD`)恒定时间比较 → 签 HMAC-SHA256 JWT(含 jti/exp)→ httpOnly+Secure+SameSite=Strict cookie。
- 守卫校验 JWT + KV 黑名单;登出把 jti 入黑名单。
- 端点:stats(概览)、sessions(分页)、sessions/:id(对话详情,从 agent_state.context 解析)。

### 前端 Markdown 渲染
- 背景:AI 回复、欢迎词、简历均为 Markdown;后端 `reply`/`welcome` 下发原始 Markdown 文本,渲染在前端完成。
- 库:`marked@18`(解析)+ `dompurify@3`(消毒),**自托管**于 `public/vendor/`(经 ASSETS 绑定托管),不用 CDN(Cloudflare 国内可达性差 + 避免外部请求)。`index.html` 按序引入:marked → purify → markdown.js → terminal.js。
- 渲染入口:`public/markdown.js` 的全局 `renderMarkdown(text)` —— `marked.parse(gfm+breaks)` → `DOMPurify.sanitize`,返回安全 HTML。库缺失时兜底为转义纯文本(绝不注入原始 HTML)。
- 打字机衔接:`terminal.js` 的 `typeln(text, cls, render)` 逐字仍用 `textContent`(保留终端手感),打字结束后若 `render` 为真,整段替换为 `innerHTML = renderMarkdown(text)` 并加 `markdown` class 供 CSS 覆盖 pre-wrap。规避"逐字往 innerHTML 追加破坏标签闭合"。AI 回复、欢迎词均走 `render=true`;系统/用户/错误行仍纯文本。
- XSS:DOMPurify 剥离 `<script>`、`on*` 事件属性、`javascript:`/`data:` 危险协议;链接经 `afterSanitizeAttributes` 钩子统一加 `target=_blank` + `rel=noopener noreferrer`。

## 安全要点(已实现)
- 输入:message 长度上限 4KB + 去控制字符;所有入参校验。
- 邮箱:trim 前检查换行防邮件头注入(模糊测试发现并修复);归一化小写 + 长度上限。
- 工具:唯一副作用出口;send_resume 邮箱工具内独立校验;工具循环上界 `maxIters=5`。
- Secret:全走 `wrangler secret put` / `.dev.vars`(gitignore),不入库/日志/响应。
- 滥用:每会话 100k token 硬顶;**每 IP 7 天 100 会话 / 100 万 token 双硬顶**(D1 聚合,创建期 + 每轮双检查,unknown 豁免);邮箱 7 天限频(D1 权威);IP 仅存 sha256 哈希。
- Admin:恒定时间密码比较;JWT 短有效期 + 黑名单登出;cookie httpOnly+Secure+SameSite=Strict。
- 前端渲染:AI 输出/简历经 DOMPurify 消毒后才写入 innerHTML;外链统一 `target=_blank`+`rel=noopener noreferrer`;库自托管避免外部依赖。

## 测试与覆盖率
- 90 个测试:workers project 77 个(单元 + 集成 + 模糊)+ frontend project 13 个(Markdown 渲染/XSS 消毒/兜底/DOM 替换,jsdom 环境,加载 `public/vendor` 真实部署副本),全部通过。
- istanbul 覆盖率(仅统计 `src/**`,前端静态 JS 不纳入):语句 91.1% / 分支 82.1% / 函数 92.2% / 行 92.17%,均 ≥ 80% 门槛。
- 说明:`agent/agentscope.ts` 为 AgentScope 集成层,仅在真实 DeepSeek 下执行(P3 已用真实 key 端到端验证:token 累加、D1 记忆、会话隔离);单测用 ChatAgent 接口 mock 覆盖 chat 处理器逻辑。

## 待验证(交付前)
- 真实工具调用链路:read_resume/send_resume 单测用 mock Resend 全通过,但"真实模型调用工具 + 真实发信"未跑(缺 Resend 收件邮箱)。部署前需用真实 DeepSeek + Resend key 验证。

## 本地开发
```
npm install
npx wrangler d1 migrations apply mycard --local
# .dev.vars 填 DEEPSEEK_API_KEY / RESEND_API_KEY / ADMIN_PASSWORD / JWT_SECRET / RESEND_FROM
npm run dev          # 终端页 /,后台 /admin
npm test             # 全部测试
npm run coverage     # 覆盖率(istanbul)
```
