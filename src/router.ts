import type { Env } from "./env.d.ts";
import { jsonError } from "./lib/json.ts";

// 路由处理器签名;params 为路径参数(如 :id)
export type RouteHandler = (
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  params: Record<string, string>,
) => Promise<Response> | Response;

interface Route {
  method: string;
  // 预编译的路径匹配:支持 :param 占位
  pattern: RegExp;
  paramNames: string[];
  handler: RouteHandler;
}

/**
 * 轻量路由表:按注册顺序匹配 method + path,支持 :param 路径参数。
 * 选择自研而非引三方框架,以保持 Workers bundle 纯净、零运行时依赖。
 */
export class Router {
  private routes: Route[] = [];

  /**
   * 注册一条路由。
   * @param method HTTP 方法(大写)
   * @param path 路径模板,如 "/api/admin/sessions/:id"
   * @param handler 处理器
   */
  add(method: string, path: string, handler: RouteHandler): void {
    const paramNames: string[] = [];
    // 将 :param 转成命名捕获组,其余字符原样匹配
    const source = path.replace(/:[A-Za-z_]+/g, (m) => {
      paramNames.push(m.slice(1));
      return "([^/]+)";
    });
    this.routes.push({
      method,
      pattern: new RegExp(`^${source}$`),
      paramNames,
      handler,
    });
  }

  /**
   * 分发请求到匹配的路由。
   * @returns 匹配则返回处理器响应;method 不匹配返回 405;完全无匹配返回 null(交由上层处理静态资源)
   */
  async dispatch(
    request: Request,
    env: Env,
    ctx: ExecutionContext,
  ): Promise<Response | null> {
    const url = new URL(request.url);
    let pathMatchedButMethodNot = false;

    for (const route of this.routes) {
      const match = route.pattern.exec(url.pathname);
      if (!match) continue;
      // 路径匹配但方法不符,记录以便返回 405 而非 404
      if (route.method !== request.method) {
        pathMatchedButMethodNot = true;
        continue;
      }
      const params: Record<string, string> = {};
      route.paramNames.forEach((name, i) => {
        // 捕获组从索引 1 开始;路径参数解码
        params[name] = decodeURIComponent(match[i + 1] ?? "");
      });
      return route.handler(request, env, ctx, params);
    }

    if (pathMatchedButMethodNot) {
      return jsonError(405, "method_not_allowed", "请求方法不被允许");
    }
    return null;
  }
}
