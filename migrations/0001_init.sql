-- mycard 初始 D1 schema
-- 三张表:agent_state(AgentScope 记忆)、sessions(会话与 token 预算)、email_log(发信审计与限频)

-- AgentScope 的持久化状态表(与 ~/code/workers-agentscope 参考工程一致)。
-- 每个会话(agent_id)一行,context 为 JSON.stringify(Msg[]) 即多轮对话历史,
-- metadata 为 JSON(replyId/curIter/curSummary 等)。agent_id 等于 sessions.id,实现记忆按会话隔离。
CREATE TABLE IF NOT EXISTS agent_state (
  agent_id   TEXT PRIMARY KEY,            -- 会话标识,等于 sessions.id 与 Agent.name
  context    TEXT NOT NULL DEFAULT '[]',  -- JSON Msg[],对话历史(admin 可直接解析回放)
  metadata   TEXT NOT NULL DEFAULT '{}',  -- JSON,AgentScope 内部元数据
  updated_at TEXT NOT NULL                -- 最后写入时间(ISO 字符串)
);

-- 会话表:每次访问分配一个 uuid,记录 token 预算消耗与断开状态。
-- token 计量来源:agent.replyStream 的 MODEL_CALL_END 事件的 input_tokens+output_tokens 累加。
CREATE TABLE IF NOT EXISTS sessions (
  id             TEXT PRIMARY KEY,               -- uuid v4,同时作为 agent_state.agent_id
  created_at     INTEGER NOT NULL,               -- 创建时间(epoch ms)
  last_active_at INTEGER NOT NULL,               -- 最后活跃时间(epoch ms)
  tokens_used    INTEGER NOT NULL DEFAULT 0,     -- 已消耗 token 累加值
  turns          INTEGER NOT NULL DEFAULT 0,     -- 已完成对话轮数
  status         TEXT NOT NULL DEFAULT 'active',  -- active | disconnected
  ip_hash        TEXT,                            -- 客户端 IP 的哈希(统计/防滥用,不存明文)
  user_agent     TEXT                             -- 客户端 UA(统计用)
);
CREATE INDEX IF NOT EXISTS idx_sessions_created ON sessions(created_at);
CREATE INDEX IF NOT EXISTS idx_sessions_status ON sessions(status);

-- 邮件发送日志:7 天限频的权威记录 + 审计源(KV 仅作快路径缓存)。
CREATE TABLE IF NOT EXISTS email_log (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  email       TEXT NOT NULL,                     -- 归一化后的收件人(小写)
  session_id  TEXT,                              -- 触发发送的会话(可空)
  status      TEXT NOT NULL,                     -- sent | failed | rate_limited
  provider_id TEXT,                              -- Resend 返回的 message id(失败为空)
  created_at  INTEGER NOT NULL                   -- 记录时间(epoch ms)
);
CREATE INDEX IF NOT EXISTS idx_email_email_time ON email_log(email, created_at);
