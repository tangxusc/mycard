// Markdown 渲染 + XSS 消毒模块:浏览器与前端测试共用同一份逻辑。
// 抽成独立文件的原因:terminal.js 是 IIFE 不可被测试 import,
// 把渲染逻辑独立出来后可在 happy-dom 环境下单独断言渲染与消毒行为。
(function (global) {
  "use strict";

  // 为 DOMPurify 注册 afterSanitizeAttributes 钩子:所有 <a> 统一新窗口打开,
  // 并加 rel=noopener noreferrer 切断 window.opener 引用(防反向钓鱼)。
  // 仅在库已就绪时注册,避免测试/加载顺序异常时报错。
  if (global.DOMPurify && typeof global.DOMPurify.addHook === "function") {
    global.DOMPurify.addHook("afterSanitizeAttributes", function (node) {
      // 只处理锚点元素;外链在终端里点击应跳新标签而非顶掉会话页
      if (node.tagName === "A") {
        node.setAttribute("target", "_blank");
        node.setAttribute("rel", "noopener noreferrer");
      }
    });
  }

  /**
   * 把 Markdown 文本解析为经消毒的安全 HTML 字符串。
   * 供 terminal.js 在打字机结束后写入 innerHTML。
   * @param {string} text Markdown 源文本(AI 回复 / 欢迎词等)
   * @returns {string} 可安全写入 innerHTML 的 HTML;
   *   marked 或 DOMPurify 任一缺失时,退化为转义后的纯文本(绝不注入原始 HTML)
   */
  global.renderMarkdown = function (text) {
    // 统一转字符串,兼容 null/undefined/非字符串输入
    var src = String(text == null ? "" : text);

    // 兜底:库未就绪时不做 Markdown 解析,仅转义尖括号与 & 后原样返回,
    // 保证即使 CDN/资源加载失败也不会把用户可见文本变成 HTML 注入面
    if (!global.marked || !global.DOMPurify) {
      return src
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
    }

    // gfm: 启用 GitHub 风格(表格、删除线等,简历大量用表格);
    // breaks: 单个换行也转 <br>,贴合简历行尾两空格 / 单换行的书写习惯
    var html = global.marked.parse(src, { gfm: true, breaks: true });

    // DOMPurify 消毒:默认剥离 <script>、on* 事件属性、javascript:/data: 危险协议,
    // 这是把 AI 输出 / 简历内容写入 innerHTML 的安全前提(必需,不可省)
    return global.DOMPurify.sanitize(html);
  };
})(typeof window !== "undefined" ? window : globalThis);
