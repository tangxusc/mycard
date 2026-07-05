/**
 * Worker 运行时环境类型。
 *
 * bindings 与 vars 由 `wrangler types` 生成到 worker-configuration.d.ts 的
 * Cloudflare.Env(经 __BaseEnv_Env)。secrets 不在 wrangler.jsonc 中,
 * 故在此通过声明合并补充到 Cloudflare.Env。
 *
 * 修改 wrangler.jsonc 后需重跑 `npm run typecheck` 前的 `wrangler types`(见 README)。
 */
declare global {
  namespace Cloudflare {
    interface Env {
      // ---- secrets(wrangler secret put 写入;本地 .dev.vars)----
      DEEPSEEK_API_KEY: string;
      RESEND_API_KEY: string;
      ADMIN_PASSWORD: string;
      JWT_SECRET: string;
    }
  }
}

// 项目内统一用 Env 引用完整环境类型(bindings + vars + secrets)
export type Env = Cloudflare.Env;
