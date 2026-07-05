# 我的AI名片

仿 Linux SSH 终端的 AI 名片:访客与了解主人简历的 AI 多轮对话,可索要简历发送到邮箱(每邮箱 7 天限一次);含 admin 后台统计。

技术栈:Cloudflare Workers + D1 + KV,LLM 用 DeepSeek(经 AgentScope 2.0 TS),邮件用 Resend。架构详见 [docs/architecture.md](docs/architecture.md)。

## 本地开发

```sh
npm install

# 本地 D1 建表
npx wrangler d1 migrations apply mycard --local

# 配置本地密钥(该文件已 gitignore)
cat > .dev.vars <<'EOF'
DEEPSEEK_API_KEY=你的DeepSeek密钥
RESEND_API_KEY=你的Resend密钥
ADMIN_PASSWORD=设置一个后台密码
JWT_SECRET=设置一个随机长字符串
RESEND_FROM=onboarding@resend.dev
EOF

npm run dev        # 终端页 http://localhost:8787/,后台 /admin
```

## 测试

```sh
npm test           # 全部测试(单元 + 集成 + 模糊)
npm run coverage   # 覆盖率(istanbul,门槛 80%)
npm run typecheck  # 类型检查
```

## 内容维护

`content/welcome.md`(欢迎词)与 `content/resume.md`(简历)随代码打包,修改后需重新部署(`npm run deploy`)。

## 部署到 Cloudflare

```sh
# 1. 登录(打开浏览器授权)
npx wrangler login

# 2. 创建 D1,把输出的 database_id 填入 wrangler.jsonc 的 d1_databases[0].database_id
npx wrangler d1 create mycard

# 3. 创建 KV,把输出的 id 填入 wrangler.jsonc 的 kv_namespaces[0].id
npx wrangler kv namespace create KV

# 4. 远程建表
npx wrangler d1 migrations apply mycard --remote

# 5. 注入生产密钥(逐条执行,交互输入)
npx wrangler secret put DEEPSEEK_API_KEY
npx wrangler secret put RESEND_API_KEY
npx wrangler secret put ADMIN_PASSWORD
npx wrangler secret put JWT_SECRET

# 6. 在 wrangler.jsonc 把 vars.RESEND_FROM 改为你在 Resend 验证过的发件域名地址

# 7. 部署
npm run deploy
```

## 部署后冒烟验证

```sh
BASE=https://<你的worker>.workers.dev
curl -s $BASE/api/health                          # {"status":"ok"...}
curl -s -X POST $BASE/api/session                 # 返回 sessionId + welcome
# 浏览器打开 $BASE/ 进行一轮真实对话
# 浏览器打开 $BASE/admin 用 ADMIN_PASSWORD 登录看统计
```

> 交付前建议:用真实 DeepSeek + Resend key 完整走一遍"要简历→提供邮箱→收到邮件"链路,确认工具调用与真实发信正常(本地/CI 用 mock 覆盖了逻辑,但未发真实邮件)。
