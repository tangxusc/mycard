// 前端终端逻辑:建会话 → 打印欢迎 banner → 多轮对话 → token 用量展示 → 超额断开。
(function () {
  "use strict";

  const output = document.getElementById("output");
  const inputLine = document.getElementById("input-line");
  const input = document.getElementById("input");
  const statusBar = document.getElementById("status-bar");

  // 会话状态
  let sessionId = null;
  let tokenBudget = 0;
  let tokensUsed = 0;
  let disconnected = false;
  let busy = false;

  /**
   * 更新底部状态栏(token 用量)。
   */
  function renderStatus() {
    if (!statusBar) return;
    if (disconnected) {
      statusBar.textContent = "● 连接已关闭";
      statusBar.className = "status disconnected";
      return;
    }
    statusBar.textContent =
      "● 已连接  tokens " + tokensUsed + " / " + tokenBudget;
    statusBar.className = "status connected";
  }

  /**
   * 向输出区追加一行文本。
   * @param {string} text 文本内容
   * @param {string} cls 行样式类(system/assistant/user/error)
   */
  function println(text, cls) {
    const div = document.createElement("div");
    div.className = "line" + (cls ? " " + cls : "");
    div.textContent = text;
    output.appendChild(div);
    window.scrollTo(0, document.body.scrollHeight);
  }

  /**
   * 逐字打印文本(打字机效果),可选在打印完成后按 Markdown 渲染整段。
   * 逐字阶段始终用 textContent(纯文本),规避逐字往 innerHTML 追加破坏标签闭合;
   * 打字机跑完后再一次性把整段替换为渲染好的 HTML,兼顾终端手感与富文本呈现。
   * @param {string} text 文本(render 为真时视为 Markdown 源)
   * @param {string} cls 行样式类
   * @param {boolean} [render] 为真时,打字结束后把整段渲染为 Markdown HTML
   * @returns {Promise<void>} 打印(及渲染)完成
   */
  function typeln(text, cls, render) {
    return new Promise((resolve) => {
      const div = document.createElement("div");
      div.className = "line" + (cls ? " " + cls : "");
      output.appendChild(div);
      let i = 0;
      const step = () => {
        i += 2;
        div.textContent = text.slice(0, i);
        window.scrollTo(0, document.body.scrollHeight);
        if (i < text.length) {
          setTimeout(step, 12);
        } else {
          // 打字结束:如需渲染 Markdown,整段替换为消毒后的 HTML,
          // 并加 markdown class 让 CSS 覆盖 pre-wrap、套用富文本样式
          if (render && typeof window.renderMarkdown === "function") {
            div.classList.add("markdown");
            div.innerHTML = window.renderMarkdown(text);
            window.scrollTo(0, document.body.scrollHeight);
          }
          resolve();
        }
      };
      step();
    });
  }

  // "思考中" 指示器的定时器与节点
  let thinkingTimer = null;
  let thinkingNode = null;

  /**
   * 显示 "思考中..." 动画(等待模型回复时)。
   */
  function startThinking() {
    thinkingNode = document.createElement("div");
    thinkingNode.className = "line system";
    output.appendChild(thinkingNode);
    let dots = 0;
    const tick = () => {
      dots = (dots + 1) % 4;
      thinkingNode.textContent = "思考中" + ".".repeat(dots);
      window.scrollTo(0, document.body.scrollHeight);
    };
    tick();
    thinkingTimer = setInterval(tick, 400);
  }

  /**
   * 停止 "思考中" 动画并移除节点。
   */
  function stopThinking() {
    if (thinkingTimer) {
      clearInterval(thinkingTimer);
      thinkingTimer = null;
    }
    if (thinkingNode) {
      thinkingNode.remove();
      thinkingNode = null;
    }
  }

  /**
   * 启动会话:请求 /api/session,打印欢迎词,开放输入。
   */
  async function boot() {
    println("正在建立连接...", "system");
    try {
      const res = await fetch("/api/session", { method: "POST" });
      // IP 限流(429):显示后端友好提示,刷新无用,不落入通用"刷新重试"文案
      if (res.status === 429) {
        const data = await res.json().catch(function () {
          return null;
        });
        println((data && data.message) || "访问过于频繁,请稍后再来。", "error");
        return;
      }
      if (!res.ok) throw new Error("session failed: " + res.status);
      const data = await res.json();
      sessionId = data.sessionId;
      tokenBudget = data.tokenBudget;
      tokensUsed = 0;
      println(
        "Connected. session=" + sessionId + " budget=" + tokenBudget + " tokens",
        "system",
      );
      println("", "system");
      // 欢迎词是 Markdown(含列表等块结构),整段打字后一次性渲染;
      // 不再按 \n 拆行(逐行会把列表拆成独立行,破坏块结构)
      await typeln(String(data.welcome || ""), "assistant", true);
      inputLine.hidden = false;
      renderStatus();
      input.focus();
    } catch (e) {
      println("连接失败,请刷新页面重试。", "error");
    }
  }

  /**
   * 提交一轮对话到 /api/chat 并渲染回复。
   * @param {string} message 用户输入
   */
  async function send(message) {
    busy = true;
    startThinking();
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: message }),
      });
      const data = await res.json();
      stopThinking();

      // 更新 token 用量
      if (typeof data.tokensUsed === "number") tokensUsed = data.tokensUsed;
      renderStatus();

      if (res.status === 409 || (data && data.disconnected)) {
        if (data && data.reply) {
          await typeln(data.reply, "assistant", true);
        }
        endSession();
        return;
      }
      if (!res.ok) {
        println((data && data.message) || "请求出错。", "error");
        return;
      }
      await typeln(data.reply || "", "assistant", true);
      if (data.disconnected) {
        endSession();
      }
    } catch (e) {
      stopThinking();
      println("网络错误,请稍后重试。", "error");
    } finally {
      busy = false;
    }
  }

  /**
   * 结束会话:打印断开信息并禁用输入。
   */
  function endSession() {
    disconnected = true;
    renderStatus();
    println("", "system");
    println("Connection closed by remote host. (token 预算已用尽)", "system");
    println("刷新页面可开启新会话。", "system");
    input.disabled = true;
    inputLine.hidden = true;
  }

  // 回车提交
  input.addEventListener("keydown", function (e) {
    if (e.key !== "Enter" || busy || disconnected) return;
    const message = input.value.trim();
    if (!message) return;
    println("guest@mycard:~$ " + message, "user");
    input.value = "";
    send(message);
  });

  boot();
})();
