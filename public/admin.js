// 后台前端逻辑:登录 → 拉取统计/会话列表 → 查看单会话对话。
(function () {
  "use strict";

  const loginView = document.getElementById("login-view");
  const dashboardView = document.getElementById("dashboard-view");
  const loginForm = document.getElementById("login-form");
  const passwordInput = document.getElementById("password");
  const loginError = document.getElementById("login-error");
  const logoutBtn = document.getElementById("logout-btn");
  const statsEl = document.getElementById("stats");
  const sessionsBody = document.querySelector("#sessions-table tbody");
  const detailWrap = document.getElementById("session-detail");
  const detailContent = document.getElementById("detail-content");

  /**
   * 切换到仪表盘视图并加载数据。
   */
  async function showDashboard() {
    loginView.hidden = true;
    dashboardView.hidden = false;
    await Promise.all([loadStats(), loadSessions()]);
  }

  /**
   * 格式化 epoch 毫秒为本地时间字符串。
   * @param {number} ms epoch 毫秒
   * @returns {string} 本地时间
   */
  function fmtTime(ms) {
    return new Date(ms).toLocaleString("zh-CN");
  }

  /**
   * 加载概览统计并渲染卡片。
   */
  async function loadStats() {
    const res = await fetch("/api/admin/stats");
    if (!res.ok) return;
    const s = await res.json();
    const cards = [
      ["总会话", s.totalSessions],
      ["活跃", s.activeSessions],
      ["已断开", s.disconnectedSessions],
      ["总 tokens", s.totalTokens],
      ["总轮数", s.totalTurns],
      ["已发简历", s.emailsSent],
      ["发送失败", s.emailsFailed],
    ];
    statsEl.innerHTML = "";
    for (const [label, value] of cards) {
      const div = document.createElement("div");
      div.className = "card";
      div.innerHTML =
        '<div class="value"></div><div class="label"></div>';
      div.querySelector(".value").textContent = String(value);
      div.querySelector(".label").textContent = label;
      statsEl.appendChild(div);
    }
  }

  /**
   * 加载会话列表并渲染表格。
   */
  async function loadSessions() {
    const res = await fetch("/api/admin/sessions?limit=50");
    if (!res.ok) return;
    const data = await res.json();
    sessionsBody.innerHTML = "";
    for (const s of data.sessions) {
      const tr = document.createElement("tr");
      const cells = [
        s.id.slice(0, 8),
        fmtTime(s.created_at),
        s.tokens_used,
        s.turns,
        s.status,
      ];
      for (const c of cells) {
        const td = document.createElement("td");
        td.textContent = String(c);
        tr.appendChild(td);
      }
      tr.addEventListener("click", () => loadDetail(s.id));
      sessionsBody.appendChild(tr);
    }
  }

  /**
   * 加载并渲染单会话对话详情。
   * @param {string} id 会话 id
   */
  async function loadDetail(id) {
    const res = await fetch("/api/admin/sessions/" + encodeURIComponent(id));
    if (!res.ok) return;
    const data = await res.json();
    detailWrap.hidden = false;
    detailContent.innerHTML = "";
    // conversation 为 AgentScope Msg 数组;尽力渲染角色与文本
    for (const msg of data.conversation) {
      const div = document.createElement("div");
      div.className = "msg";
      const role = msg && msg.role ? msg.role : "?";
      const text = extractText(msg);
      div.innerHTML = '<span class="role"></span><span class="text"></span>';
      div.querySelector(".role").textContent = "[" + role + "] ";
      div.querySelector(".text").textContent = text;
      detailContent.appendChild(div);
    }
    detailWrap.scrollIntoView({ behavior: "smooth" });
  }

  /**
   * 从 AgentScope Msg 中提取文本内容(content 可能是字符串或 block 数组)。
   * @param {any} msg 消息对象
   * @returns {string} 文本
   */
  function extractText(msg) {
    if (!msg || msg.content == null) return "";
    if (typeof msg.content === "string") return msg.content;
    if (Array.isArray(msg.content)) {
      return msg.content
        .map((b) => (b && typeof b.text === "string" ? b.text : ""))
        .join("");
    }
    return "";
  }

  // 登录提交
  loginForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    loginError.hidden = true;
    const res = await fetch("/api/admin/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: passwordInput.value }),
    });
    if (res.ok) {
      passwordInput.value = "";
      showDashboard();
    } else {
      loginError.textContent = "登录失败,密码错误。";
      loginError.hidden = false;
    }
  });

  // 登出
  logoutBtn.addEventListener("click", async () => {
    await fetch("/api/admin/logout", { method: "POST" });
    dashboardView.hidden = true;
    loginView.hidden = false;
  });

  // 首次进入尝试拉取 stats:若已有有效 cookie 则直接进仪表盘
  (async function init() {
    const res = await fetch("/api/admin/stats");
    if (res.ok) {
      showDashboard();
    }
  })();
})();
