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

// 测试配置:拆成两个 project 并存
// - workers:后端在真实 workerd 运行时(miniflare 提供 D1/KV/ASSETS 绑定)中跑
// - frontend:前端渲染逻辑在 happy-dom 环境跑(terminal.js 的 renderMarkdown 依赖 DOM/浏览器全局)
// 覆盖率阈值放在顶层、只统计 src/**,与前端纯静态资源解耦。
export default defineConfig({
  test: {
    projects: [
      {
        // 后端 Worker 测试:沿用原 cloudflareTest 插件与绑定
        extends: true,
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
          name: "workers",
          // 仅纳入后端测试目录,排除前端 DOM 测试
          include: ["test/unit/**/*.test.ts", "test/integration/**/*.test.ts", "test/fuzz/**/*.test.ts"],
        },
      },
      {
        // 前端渲染测试:jsdom 提供 window/document,不套 workers 池。
        // 用 jsdom 而非 happy-dom:DOMPurify 官方在 jsdom 下验证,
        // happy-dom 会错误解包消毒结果的首个顶层元素(与真实浏览器行为不符)。
        test: {
          name: "frontend",
          environment: "jsdom",
          include: ["test/frontend/**/*.test.ts"],
        },
      },
    ],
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
