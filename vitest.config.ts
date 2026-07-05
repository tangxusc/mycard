import { defineConfig } from "vitest/config";
import {
  cloudflareTest,
  readD1Migrations,
} from "@cloudflare/vitest-pool-workers";
import path from "node:path";

// 在 Node 侧读取 migrations/ 下的迁移文件,作为绑定注入测试运行时,
// 测试内用 applyD1Migrations(env.DB, env.TEST_MIGRATIONS) 应用到本地 D1
const migrations = await readD1Migrations(
  path.join(import.meta.dirname, "migrations"),
);

// 测试配置(vitest v4 + vitest-pool-workers v0.18 新式 API):
// cloudflareTest 插件在真实 workerd 运行时中跑测试,miniflare 提供 D1/KV/ASSETS 本地绑定,
// 保证测试环境与线上一致。
export default defineConfig({
  plugins: [
    cloudflareTest({
      // 直接复用 wrangler.jsonc 的绑定定义,避免重复配置
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: {
        compatibilityFlags: ["nodejs_compat"],
        // 把迁移数组作为绑定注入,供测试 setup 使用
        bindings: { TEST_MIGRATIONS: migrations },
      },
    }),
  ],
  test: {
    coverage: {
      // vitest-pool-workers 的代码在 workerd isolate 内执行,v8 覆盖率无法采集,
      // 必须用 istanbul(源码插桩)才能正确统计。
      provider: "istanbul",
      // 覆盖率门槛:行/分支均需 ≥ 80%,不达标测试失败
      thresholds: {
        lines: 80,
        branches: 80,
        functions: 80,
        statements: 80,
      },
      include: ["src/**/*.ts"],
      exclude: ["src/env.d.ts", "**/*.d.ts"],
    },
  },
});
