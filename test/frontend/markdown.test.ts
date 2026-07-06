// @vitest-environment jsdom
// 前端 Markdown 渲染的 DOM 测试。
// 直接加载 public/vendor 下真实部署的库副本 + public/markdown.js,
// 保证测的就是线上跑的代码,而非 node_modules 的 npm 入口。
// 用 jsdom:DOMPurify 在 happy-dom 下会解包消毒结果首元素(与浏览器不符)。
import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

// 在 happy-dom 全局作用域执行一个脚本文件。
// 用 new Function 执行:UMD 头部 `typeof exports/module` 在此作用域均为 undefined,
// 会走 globalThis.<name>=... 分支,从而把 marked / DOMPurify 挂到全局。
function loadScript(relPath: string): void {
  const code = readFileSync(
    path.join(import.meta.dirname, relPath),
  ).toString();
  new Function(code)();
}

beforeAll(() => {
  // 顺序:先库、后渲染模块(markdown.js 注册 DOMPurify 钩子需库先就绪)
  loadScript("../../public/vendor/marked.umd.js");
  loadScript("../../public/vendor/purify.min.js");
  loadScript("../../public/markdown.js");
});

// 取全局 renderMarkdown(markdown.js 挂到 window/globalThis)
function render(text: unknown): string {
  return (globalThis as any).renderMarkdown(text as string);
}

describe("renderMarkdown 各 Markdown 语法渲染", () => {
  it("标题渲染为 h1/h2/h3", () => {
    const html = render("# 一级\n\n## 二级\n\n### 三级");
    expect(html).toMatch(/<h1[^>]*>一级<\/h1>/);
    expect(html).toMatch(/<h2[^>]*>二级<\/h2>/);
    expect(html).toMatch(/<h3[^>]*>三级<\/h3>/);
  });

  it("**加粗** 渲染为 strong", () => {
    const html = render("**唐旭**");
    expect(html).toMatch(/<strong>唐旭<\/strong>/);
  });

  it("- 列表渲染为 ul>li", () => {
    const html = render("- 甲\n- 乙\n- 丙");
    expect(html).toContain("<ul>");
    expect(html).toMatch(/<li>甲<\/li>/);
    expect(html).toMatch(/<li>丙<\/li>/);
  });

  it("GFM 表格渲染为 table", () => {
    const html = render("| 项目 | 说明 |\n|------|------|\n| a | b |");
    expect(html).toContain("<table>");
    expect(html).toMatch(/<th>项目<\/th>/);
    expect(html).toMatch(/<td>a<\/td>/);
  });

  it("链接渲染为 a,并加 target=_blank 与 rel=noopener", () => {
    const html = render("[博客](https://tangxusc.github.io)");
    expect(html).toContain('href="https://tangxusc.github.io"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain("noopener");
    expect(html).toContain("noreferrer");
  });

  it("代码块渲染为 pre>code", () => {
    const html = render("```\nnpm run dev\n```");
    expect(html).toContain("<pre>");
    expect(html).toContain("<code");
    expect(html).toContain("npm run dev");
  });

  it("--- 渲染为 hr", () => {
    const html = render("上\n\n---\n\n下");
    expect(html).toContain("<hr>");
  });
});

describe("renderMarkdown XSS 消毒", () => {
  it("剥离 <script> 标签", () => {
    const html = render("正常\n\n<script>alert(1)</script>");
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("alert(1)</script>");
  });

  it("剥离 img 的 onerror 事件属性", () => {
    const html = render('<img src=x onerror="alert(1)">');
    expect(html).not.toContain("onerror");
  });

  it("javascript: 伪协议链接不产生可点击的危险 href", () => {
    // marked 语法链接:即便生成 <a>,DOMPurify 也会剥掉 javascript: 的 href,
    // 使其不可点击(无 href 或 href 不含 javascript:)
    const html = render("[点我](javascript:alert1)");
    const div = document.createElement("div");
    div.innerHTML = html;
    const a = div.querySelector("a");
    expect(a === null || !(a.getAttribute("href") || "").includes("javascript")).toBe(true);
  });

  it("DOMPurify 清除内联 HTML 链接的 javascript: 协议", () => {
    // 内联 <a> 走 DOMPurify:整体被转义为纯文本,不产生可点击链接
    const html = render('<a href="javascript:alert(1)">x</a>');
    const div = document.createElement("div");
    div.innerHTML = html;
    const a = div.querySelector("a");
    // 要么无 a 标签,要么其 href 不含 javascript:
    expect(a === null || !(a.getAttribute("href") || "").includes("javascript")).toBe(true);
  });
});

describe("renderMarkdown 兜底与容错", () => {
  it("库缺失时退化为转义纯文本,不注入原始 HTML", () => {
    const saved = (globalThis as any).marked;
    try {
      // 临时移除 marked 触发兜底分支
      (globalThis as any).marked = undefined;
      const html = render("<b>x</b> & <i>y</i>");
      expect(html).not.toContain("<b>");
      expect(html).toContain("&lt;b&gt;");
      expect(html).toContain("&amp;");
    } finally {
      (globalThis as any).marked = saved;
    }
  });

  it("null/undefined 输入返回空串", () => {
    expect(render(null)).toBe("");
    expect(render(undefined)).toBe("");
  });
});

describe("打字机结束后的 DOM 替换行为", () => {
  it("render=true 尾步应把 div 替换为渲染 HTML 并加 markdown class", () => {
    // 复刻 terminal.js typeln 的渲染尾步:文本先纯文本、结束后整段渲染
    const div = document.createElement("div");
    div.className = "line assistant";
    const text = "## 标题\n\n- 项目一\n- 项目二";
    // 打字阶段是纯文本
    div.textContent = text;
    expect(div.innerHTML).not.toContain("<h2>");
    // 尾步:加 class + 渲染
    div.classList.add("markdown");
    div.innerHTML = render(text);
    expect(div.classList.contains("markdown")).toBe(true);
    expect(div.innerHTML).toMatch(/<h2[^>]*>标题<\/h2>/);
    expect(div.querySelectorAll("li").length).toBe(2);
  });
});
