// 引入 vitest-pool-workers 提供的 cloudflare:test 模块类型(SELF、env、applyD1Migrations 等)
// 该声明位于包的 ./types 子路径导出,需显式引用
/// <reference types="@cloudflare/vitest-pool-workers/types" />

import type { D1Migration } from "@cloudflare/vitest-pool-workers";

// cloudflare:test 的 env 类型为 Cloudflare.Env,通过声明合并补充测试专用绑定
declare global {
  namespace Cloudflare {
    interface Env {
      // vitest.config.ts 通过 miniflare.bindings 注入的迁移数组
      TEST_MIGRATIONS: D1Migration[];
    }
  }
}
