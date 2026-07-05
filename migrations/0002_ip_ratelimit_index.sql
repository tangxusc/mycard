-- IP 维度限流:支持按 IP + 时间窗聚合会话数与 token 用量
-- 复合列顺序 (ip_hash, created_at):等值列在前、范围列在后,
-- 同时服务 WHERE ip_hash = ? AND created_at >= ? 的过滤与范围裁剪。
CREATE INDEX IF NOT EXISTS idx_sessions_ip_created ON sessions(ip_hash, created_at);
