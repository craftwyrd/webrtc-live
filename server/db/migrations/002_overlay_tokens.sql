-- 桌面弹幕助手令牌（tickets.kind = 'overlay'）：展示用的备注和签发时间
ALTER TABLE tickets ADD COLUMN label TEXT;
ALTER TABLE tickets ADD COLUMN created_at TEXT;
